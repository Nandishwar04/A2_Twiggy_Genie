export interface ToolSpec { name: string; description: string; schema: Record<string, unknown> }
export interface ToolCall { id: string; name: string; input: Record<string, unknown>; malformed?: boolean }
export interface ToolOutput { call: ToolCall; text: string; isError: boolean }

export interface Usage { input: number; cacheRead: number; cacheWrite: number; output: number }
export const noUsage = (): Usage => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
export const addUsage = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, output: a.output + b.output,
});

export type Stop = "done" | "tools" | "truncated" | "refusal";
/** What the service says it was: its own id for the response and the model that produced it. */
export interface Served { id: string; model: string }
/**
 * One answer from the service, for the record. `response_id` and `model` are only what the service itself reported;
 * `requested_model` is what we asked for and proves nothing. `endpoint` tells the real API from a test double.
 */
export interface ModelResponse {
  provider: string; endpoint: string; response_id: string | null; model: string | null; requested_model: string;
  status: "completed" | "truncated" | "cancelled" | "failed"; at: string;
}
export interface TurnResult { calls: ToolCall[]; stop: Stop; usage: Usage; served?: Served }

/** A provider keeps history in its own native message format, which we only ever append to. */
export interface LlmProvider {
  readonly name: "anthropic" | "openai" | "scripted";
  readonly model: string;
  /** Where requests go, so that a test double can never be reported as the real service. */
  readonly endpoint?: string;
  addUser(history: unknown[], text: string): void;
  addToolResults(history: unknown[], results: ToolOutput[]): void;
  /** Runs one model call, streaming text, and appends the reply to `history`. */
  run(args: { system: string; tools: ToolSpec[]; history: unknown[]; onText: (delta: string) => void; /** Called as soon as the service identifies its response, which may never complete. */ onServed?: (s: Served) => void; signal?: AbortSignal }): Promise<TurnResult>;
}
