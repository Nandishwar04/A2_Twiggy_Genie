/**
 * Runs a conversation between a simulated user and the agent and writes down everything that
 * happens, in order. It decides nothing about success; see scoring.ts.
 */
import { addUsage, newAgentState, noUsage, runTurn, type LlmProvider, type ModelResponse, type ToolHost, type Usage } from "@twiggy/agent";
import type { PreviewView } from "@twiggy/shared";
import { toolRecord, type ToolRecord } from "./evidence";
import type { StoredOrder } from "./session";

/** `approves` is what the simulated user means, known because the evaluator wrote the message. It is not guessed from the words. */
export interface UserMessage { text: string; approves: boolean; /** Confirmations whose extra spending the user approved outside the chat before saying this. */ grants?: string[] }
export type Step =
  | ({ kind: "user"; turn: number } & UserMessage)
  | ({ kind: "tool" } & ToolRecord)
  | { kind: "reply"; turn: number; text: string; error?: string };
export interface ShownPreview { turn: number; step: number; preview: PreviewView }
export interface Conversation {
  steps: Step[]; previews: ShownPreview[]; orders: StoredOrder[]; error?: string;
  usage: Usage; served: { id: string; model: string }[]; turnLatencyMs: number[];
  /** Each model answer as the service identified it. */ responses: ({ conversation_id: string; turn_id: string } & ModelResponse)[];
  /** Everything the model was sent, for checking what it really saw. */
  history: unknown[];
}
export const emptyConversation = (): Conversation => ({ steps: [], previews: [], orders: [], usage: noUsage(), served: [], turnLatencyMs: [], responses: [], history: [] });

export const tools = (c: Pick<Conversation, "steps">) => c.steps.filter((s): s is Extract<Step, { kind: "tool" }> => s.kind === "tool");
export const replies = (c: Pick<Conversation, "steps">) => c.steps.filter((s): s is Extract<Step, { kind: "reply" }> => s.kind === "reply");
export const lastTurn = (c: Pick<Conversation, "steps">) => c.steps.at(-1)?.turn ?? 0;

export async function converse(o: {
  caseId: string; provider: LlmProvider; specs: Parameters<typeof runTurn>[0]["tools"]; host: ToolHost; profile: Record<string, unknown>;
  first: UserMessage; /** The user's next message, or null when they are done. */ next: (c: Conversation) => UserMessage | null | Promise<UserMessage | null>;
  orders: () => Promise<StoredOrder[]>; maxTurns: number;
  /** Filled in as the conversation goes, so that what happened before a crash is not lost. */ into?: Conversation;
}): Promise<Conversation> {
  const c = o.into ?? emptyConversation();
  const state = newAgentState(`${o.provider.name}:${o.provider.model}`);
  c.history = state.history;
  let message: UserMessage | null = o.first;
  for (let turn = 1; message && turn <= o.maxTurns; turn++) {
    c.steps.push({ kind: "user", turn, ...message });
    const args = new Map<string, Record<string, unknown>>();
    let error: string | undefined;
    const started = Date.now();
    const r = await runTurn({
      provider: o.provider, tools: o.specs, host: o.host, state, message: message.text, profile: o.profile, signal: AbortSignal.timeout(120_000),
      onResponse: (x) => c.responses.push({ conversation_id: o.caseId, turn_id: `${o.caseId}#${turn}`, ...x }),
      onEvent: (e) => {
        if (e.type === "tool_start") args.set(e.id, e.args);
        if (e.type === "error") error = e.message;
        if (e.type !== "tool_end") return;
        const step = c.steps.length + 1;
        c.steps.push({ kind: "tool", ...toolRecord({ case_id: o.caseId, turn, step }, e.name, args.get(e.id) ?? {}, e) });
        if (e.ok && e.name === "preview_order") c.previews.push({ turn, step, preview: e.data as PreviewView });
      },
    });
    c.turnLatencyMs.push(Date.now() - started);
    c.usage = addUsage(c.usage, r.usage);
    c.served.push(...r.served);
    c.steps.push({ kind: "reply", turn, text: r.text, ...(error ? { error } : {}) });
    c.orders = await o.orders();
    // Nobody presses Stop here: this is the time limit, which is an outage and not an answer.
    if (r.stopped) throw new DOMException("The turn took longer than two minutes", "TimeoutError");
    if (error) { c.error = error; break; }
    message = await o.next(c);
  }
  return c;
}

/** The conversation as short readable lines. The full evidence is in the tool records. */
export const transcript = (c: Pick<Conversation, "steps">) => c.steps.flatMap((s) =>
  s.kind === "user" ? [`USER: ${s.text}`]
  : s.kind === "reply" ? [`GENIE: ${s.text}`, ...(s.error ? [`  ERROR ${s.error}`] : [])]
  : [`  ${s.tool} ${JSON.stringify(s.args)}`, `    ${s.status === "ok" ? "ok" : `${s.error?.code}: ${s.error?.message}`}`]);
