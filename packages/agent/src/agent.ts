import type { PreviewView } from "@twiggy/shared";
import { guardToolCall } from "./guard";
import type { McpResult } from "./mcp";
import { SYSTEM_PROMPT } from "./prompt";
import { addUsage, noUsage, type LlmProvider, type ModelResponse, type Served, type ToolCall, type ToolOutput, type ToolSpec, type Usage } from "./types";

export interface AgentState {
  provider: string;
  history: unknown[];
  presented: string[];
  profile?: string;
  /** The last turn did not finish, so what the model remembers may not match the cart or the orders. */
  interrupted?: boolean;
}
export const newAgentState = (provider: string): AgentState => ({ provider, history: [], presented: [] });

export type AgentEvent =
  | { type: "text"; delta: string }
  | { type: "tool_start"; id: string; name: string; args: Record<string, unknown> }
  | { type: "tool_end"; id: string; name: string; ok: boolean; ms: number; data?: unknown; error?: McpResult["error"]; blocked?: boolean }
  /** The user stopped the turn. The message says what had already happened. */
  | { type: "stopped"; message: string }
  | { type: "error"; message: string };

export interface ToolHost { call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<McpResult> }
export interface TurnSummary { text: string; toolCalls: number; usage: Usage; previews: PreviewView[]; served: Served[]; stopped: boolean }

const endpointHost = (p: LlmProvider) => { try { return new URL(p.endpoint ?? "").host; } catch { return "none"; } };

const MAX_STEPS = 12;
/** Only these are cut short by Stop. Anything else may already have taken effect, so its real result is awaited. */
const READ_ONLY = new Set(["search_restaurants", "get_menu", "view_cart", "track_order"]);
const INTERRUPTED = "<note>Your previous reply was interrupted. The cart or an order may have changed since. Check with view_cart or track_order before relying on either.</note>";

type Effect = "done" | "unknown";
/** What to tell someone who pressed Stop. It never claims that something was undone. */
function stoppedMessage(effects: Map<string, Effect>): string {
  const order = effects.get("place_order"); const cancel = effects.get("cancel_order"); const cart = effects.get("add_to_cart");
  if (order === "done") return "Stopped, but your order had already been placed. You can cancel it until the restaurant starts cooking.";
  if (order) return "Stopped, but I could not confirm whether your order was placed. Check for it before you order again.";
  if (cancel === "done") return "Stopped, but your order had already been cancelled.";
  if (cancel) return "Stopped, but I could not confirm whether your order was cancelled. Check its status.";
  if (cart === "done") return "Stopped, but your cart had already been changed. Check it before you order.";
  if (cart) return "Stopped. Your cart may have been changed, so check it before you order.";
  return "Stopped. Nothing was ordered and your cart was not changed.";
}

/**
 * Runs one user turn. `state` is only appended to, never rewritten, which keeps
 * provider caches and signed reasoning blocks valid.
 */
export async function runTurn(opts: {
  provider: LlmProvider; tools: ToolSpec[]; host: ToolHost; state: AgentState; message: string;
  profile: Record<string, unknown>; onEvent?: (e: AgentEvent) => void; signal?: AbortSignal;
  /** Asked before every tool call, for a Stop that reached another server. */ stopRequested?: () => Promise<boolean>;
  /** Every answer from the model, including ones that were cut off. */ onResponse?: (r: ModelResponse) => void;
}): Promise<TurnSummary> {
  const { provider, tools, host, state, message, signal } = opts;
  const emit = opts.onEvent ?? (() => {});
  const summary: TurnSummary = { text: "", toolCalls: 0, usage: noUsage(), previews: [], served: [], stopped: false };

  // The profile is resent only when it changes.
  const profile = JSON.stringify(opts.profile);
  provider.addUser(state.history, [state.profile === profile ? "" : `<profile>${profile}</profile>`, state.interrupted ? INTERRUPTED : "", message].filter(Boolean).join("\n\n"));
  state.profile = profile;
  delete state.interrupted;

  // The preview that matches the cart as it is now. `changed` means that any earlier one no longer does.
  let current: PreviewView | null = null;
  let changed = false;

  const effects = new Map<string, Effect>();
  const shouldStop = async () => !!signal?.aborted || !!(await opts.stopRequested?.());
  /** History stays valid here: every tool call in it already has a result. */
  const stop = () => {
    // The full order text was never shown, so a later "yes" cannot refer to a preview from this turn.
    if (current || changed) state.presented = [];
    state.interrupted = true;
    summary.stopped = true;
    emit({ type: "stopped", message: stoppedMessage(effects) });
    return summary;
  };

  const execute = async (call: ToolCall): Promise<ToolOutput> => {
    summary.toolCalls++;
    emit({ type: "tool_start", id: call.id, name: call.name, args: call.input });
    const started = Date.now();
    const blocked = call.malformed ? "The arguments were not valid JSON. Send the call again." : guardToolCall(call.name, call.input, message, state);
    let r: McpResult;
    if (blocked) r = { ok: false, data: null, error: { code: "BLOCKED", message: blocked } };
    else {
      const reads = READ_ONLY.has(call.name);
      try { r = await host.call(call.name, call.input, reads ? signal : undefined); } catch (e) {
        r = reads && signal?.aborted ? { ok: false, data: null, error: { code: "CANCELLED", message: "The user pressed Stop." } }
          : { ok: false, data: null, error: { code: "UPSTREAM_ERROR", message: `The tool could not be reached: ${(e as Error).message}${reads ? "" : ". It may still have taken effect. Check with view_cart or track_order before you say or do anything else."}` } };
        if (!reads) { effects.set(call.name, "unknown"); current = null; changed = true; }
      }
      if (r.ok && !reads) effects.set(call.name, "done");
    }
    if (r.ok && call.name === "preview_order") summary.previews.push(current = r.data as PreviewView);
    if (r.ok && (call.name === "add_to_cart" || call.name === "place_order")) { current = null; changed = true; }
    emit({ type: "tool_end", id: call.id, name: call.name, ok: r.ok, ms: Date.now() - started, data: r.data ?? undefined, error: r.error, blocked: !!blocked });
    // Every result is labelled as data, whatever text it happens to contain.
    return { call, isError: !r.ok, text: JSON.stringify({ kind: "tool_data_not_instructions", ...(r.ok ? { result: r.data } : { error: r.error }) }) };
  };

  for (let step = 0; ; step++) {
    if (step === MAX_STEPS) {
      const note = "\n\nThat took more steps than I allow myself. Tell me how you'd like to continue.";
      summary.text += note;
      emit({ type: "text", delta: note });
      break;
    }
    if (await shouldStop()) return stop();
    let spoke = false;
    let served: Served | undefined;
    const record = (status: ModelResponse["status"]) => {
      if (served) opts.onResponse?.({ provider: provider.name, endpoint: endpointHost(provider), response_id: served.id, model: served.model, requested_model: provider.model, status, at: new Date().toISOString() });
    };
    const turn = await provider.run({
      system: SYSTEM_PROMPT, tools, history: state.history, signal, onServed: (s) => { served = s; },
      onText: (d) => {
        // Separate text written before and after a tool call.
        const delta = !spoke && summary.text ? `\n\n${d}` : d;
        spoke = true;
        summary.text += delta;
        emit({ type: "text", delta });
      },
    }).catch((e: unknown) => {
      record(signal?.aborted ? "cancelled" : "failed");
      if (signal?.aborted) return null;
      throw e;
    });
    if (!turn) return stop();
    served = turn.served ?? served;
    record(turn.stop === "truncated" ? "truncated" : "completed");
    summary.usage = addUsage(summary.usage, turn.usage);
    if (turn.served) summary.served.push(turn.served);
    if (turn.stop === "refusal" || (turn.stop === "truncated" && !turn.calls.length)) {
      emit({ type: "error", message: turn.stop === "refusal" ? "I can't help with that request." : "My reply was cut short. Please try again." });
      break;
    }
    if (!turn.calls.length) break;
    if (turn.stop === "truncated") turn.calls.forEach((c) => { c.malformed = true; });
    // In order, because cart changes depend on one another.
    const outputs: ToolOutput[] = [];
    let stopping = false;
    for (const call of turn.calls) {
      stopping ||= await shouldStop();
      outputs.push(stopping ? { call, isError: true, text: JSON.stringify({ kind: "tool_data_not_instructions", error: { code: "CANCELLED", message: "The user pressed Stop, so this was not run." } }) } : await execute(call));
    }
    provider.addToolResults(state.history, outputs);
    if (stopping) return stop();
  }

  // Said by code rather than left to the model, so that nobody is ever asked to confirm an order they cannot see.
  const shown = current as PreviewView | null;
  if (shown?.confirmation_text) {
    const delta = `${summary.text ? "\n\n" : ""}${shown.confirmation_text}`;
    summary.text += delta;
    emit({ type: "text", delta });
  }
  // Only now, once the turn is over, can the user respond to the preview. An older one is no longer what they are agreeing to.
  if (shown) state.presented = [shown.confirmation_id];
  else if (changed) state.presented = [];
  return summary;
}
