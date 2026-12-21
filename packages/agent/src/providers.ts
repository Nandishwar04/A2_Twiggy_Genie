import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { LlmProvider, ToolCall, ToolOutput, ToolSpec, TurnResult, Usage } from "./types";

export type { LlmProvider, ModelResponse, ToolCall, ToolOutput, ToolSpec, TurnResult, Usage } from "./types";
export { addUsage, noUsage } from "./types";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic";
  private readonly client: Anthropic;
  readonly endpoint: string;
  constructor(readonly model = "claude-opus-5-5", client?: Anthropic) { this.client = client ?? new Anthropic(); this.endpoint = this.client.baseURL; }

  addUser(history: unknown[], text: string) {
    history.push({ role: "user", content: text } satisfies Anthropic.Beta.BetaMessageParam);
  }
  addToolResults(history: unknown[], results: ToolOutput[]) {
    history.push({
      role: "user", content: results.map((r) => ({ type: "tool_result" as const, tool_use_id: r.call.id, content: r.text, is_error: r.isError })),
    } satisfies Anthropic.Beta.BetaMessageParam);
  }
  async run({ system, tools, history, onText, onServed, signal }: Parameters<LlmProvider["run"]>[0]): Promise<TurnResult> {
    const stream = this.client.beta.messages.stream({
      model: this.model, max_tokens: 16_000,
      // Latency matters more than depth here: the rules are enforced by the backend.
      thinking: { type: "adaptive" }, output_config: { effort: "low" },
      cache_control: { type: "ephemeral" },
      // Policy refusals are retried on another model by the API itself.
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      system, messages: history as Anthropic.Beta.BetaMessageParam[],
      tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema as Anthropic.Beta.BetaTool["input_schema"] })),
    }, { signal });
    stream.on("text", onText);
    stream.on("streamEvent", (e) => { if (e.type === "message_start") onServed?.({ id: e.message.id, model: e.message.model }); });
    const m = await stream.finalMessage();
    history.push({ role: "assistant", content: m.content });
    const calls: ToolCall[] = m.content
      .filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use")
      .map((b) => ({ id: b.id, name: b.name, input: isObject(b.input) ? b.input : {}, malformed: !isObject(b.input) }));
    const u = m.usage;
    return {
      calls, served: { id: m.id, model: m.model },
      stop: m.stop_reason === "refusal" ? "refusal" : m.stop_reason === "max_tokens" ? "truncated" : calls.length ? "tools" : "done",
      usage: { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 },
    };
  }
}

export class OpenAiProvider implements LlmProvider {
  readonly name = "openai";
  private readonly client: OpenAI;
  readonly endpoint: string;
  constructor(readonly model = "gpt-6.1-terra", client?: OpenAI) { this.client = client ?? new OpenAI(); this.endpoint = this.client.baseURL; }

  addUser(history: unknown[], text: string) { history.push({ role: "user", content: text }); }
  addToolResults(history: unknown[], results: ToolOutput[]) {
    for (const r of results) history.push({ type: "function_call_output", call_id: r.call.id, output: r.text });
  }
  async run({ system, tools, history, onText, onServed, signal }: Parameters<LlmProvider["run"]>[0]): Promise<TurnResult> {
    const reasoning = /^(gpt-[5-9]|o\d)/.test(this.model);
    const stream = this.client.responses.stream({
      model: this.model, instructions: system, input: history as OpenAI.Responses.ResponseInput, max_output_tokens: 16_000,
      // Nothing is stored by the provider, so reasoning items are carried in our own history.
      store: false, ...(reasoning ? { include: ["reasoning.encrypted_content"], reasoning: { effort: "low" } } : {}),
      tools: tools.map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: t.schema, strict: false })),
    }, { signal });
    stream.on("response.output_text.delta", (e) => onText(e.delta));
    stream.on("response.created", (e) => onServed?.({ id: e.response.id, model: e.response.model }));
    const r = await stream.finalResponse();
    // A failure inside the stream arrives as a finished response with nothing in it.
    if (r.status === "failed") throw new OpenAI.APIError(undefined, r.error ?? undefined, r.error?.message ?? "The model failed to respond", undefined);
    const calls: ToolCall[] = [];
    let refused = false;
    for (const item of r.output) {
      // finalResponse() adds parsed_arguments / parsed, which the API does not accept back as input.
      history.push(JSON.parse(JSON.stringify(item, (k, v: unknown) => (k === "parsed_arguments" || k === "parsed" ? undefined : v))));
      if (item.type === "message") refused ||= item.content.some((c) => c.type === "refusal");
      if (item.type === "function_call") {
        let input: unknown;
        try { input = JSON.parse(item.arguments || "{}"); } catch { input = null; }
        calls.push({ id: item.call_id, name: item.name, input: isObject(input) ? input : {}, malformed: !isObject(input) });
      }
    }
    const cached = r.usage?.input_tokens_details?.cached_tokens ?? 0;
    const written = r.usage?.input_tokens_details?.cache_write_tokens ?? 0;
    return {
      calls, served: { id: r.id, model: r.model }, stop: r.status === "incomplete" ? "truncated" : calls.length ? "tools" : refused ? "refusal" : "done",
      usage: { input: (r.usage?.input_tokens ?? 0) - cached - written, cacheRead: cached, cacheWrite: written, output: r.usage?.output_tokens ?? 0 },
    };
  }
}

/** Explains an account or configuration problem that no retry will fix, or null for anything else. */
export function accountProblem(e: unknown, p: Pick<LlmProvider, "name" | "model">): string | null {
  const { status, code, type, message = "" } = (e ?? {}) as { status?: number; code?: string | null; type?: string | null; message?: string };
  // Both services can report an empty balance without a useful HTTP status.
  if (status === 402 || type === "insufficient_quota" || code === "insufficient_quota" || /credit balance is too low|no credits remaining/i.test(message)) return `The ${p.name} account has no credits left. Add credits with the provider, then try again.`;
  if (status === 401 || status === 403) return `The ${p.name} API key was rejected. Check it in .env and restart.`;
  if (status === 404) return `The ${p.name} model "${p.model}" is not available. Set LLM_MODEL in .env and restart.`;
  return null;
}

/** An outage or rate limit at the service: worth retrying, and no evidence about the agent. */
export function isTransient(e: unknown): boolean {
  if (!(e instanceof OpenAI.APIError || e instanceof Anthropic.APIError)) return (e as Error)?.name === "TimeoutError";
  const code = String((e as { code?: unknown }).code ?? (e as { type?: unknown }).type ?? "");
  // Errors inside a stream carry a code and no HTTP status.
  return e.status === undefined ? !/invalid/.test(code) : e.status === 408 || e.status === 409 || e.status === 429 || e.status >= 500;
}
export const isRateLimited = (e: unknown) => { const { status, code, type } = (e ?? {}) as { status?: number; code?: unknown; type?: unknown }; return status === 429 || /rate_limit/.test(`${code} ${type}`); };

/** Services echo part of a rejected key in their errors, so nothing from them is logged or saved as is. */
export const redactSecrets = (text: string) => text.replace(/\b(sk|pk|rk)-[^\s"',)]+/gi, "[key removed]").replace(/\b(Bearer|x-api-key:?)\s+[^\s"',)]+/gi, "$1 [removed]");

/** True only for the providers' own public APIs. */
export const isOfficialEndpoint = (p: LlmProvider) => { try { return ["api.openai.com", "api.anthropic.com"].includes(new URL(p.endpoint ?? "").hostname); } catch { return false; } };

/** Picks a provider from the environment, or null when no key is configured. */
export function providerFromEnv(env: Record<string, string | undefined> = process.env): LlmProvider | null {
  const want = env.LLM_PROVIDER || (env.ANTHROPIC_API_KEY ? "anthropic" : env.OPENAI_API_KEY ? "openai" : "");
  const model = env.LLM_MODEL || undefined;
  if (want === "anthropic") return new AnthropicProvider(model);
  if (want === "openai" && env.OPENAI_API_KEY) return new OpenAiProvider(model);
  return null;
}
