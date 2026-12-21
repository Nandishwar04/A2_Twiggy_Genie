/**
 * The spending limit of a live run. Every model request must reserve its worst case here before it is sent, and
 * the total of finished charges and open reservations never goes above the limit. Nothing here knows what the
 * provider will really bill: it uses reported token counts and list prices, and when in doubt the larger number.
 */
import { estimateCostUsd, type Usage } from "@twiggy/agent";

export const DEFAULT_BUDGET_USD = 0.25;
export const DEFAULT_MAX_OUTPUT = 3000;
/** Real requests average about 4 bytes a token. Two is a deliberately high count of the tokens. */
const BYTES_PER_TOKEN = 2;
/** List prices are for short prompts, so anything longer has no known price. */
const MAX_INPUT_TOKENS = 100_000;

type Env = Record<string, string | undefined>;
export interface Asked { model: string; bytes: number; maxOutput: number }
/** What the gate saw. `usage` is null whenever the provider did not say, for instance because the reply was cut off. */
export interface Outcome {
  status: "completed" | "truncated" | "cancelled" | "failed"; http_status: number | null; response_id: string | null; model: string | null; request_id: string | null;
  usage: Usage | null; latency_ms: number; first_byte_ms: number | null; error?: string;
}
export interface Entry extends Asked {
  n: number; test: string; host: string; at: string; reserved_usd: number; state: "in_flight" | "settled";
  /** Counts against the limit. Equals the reservation unless the provider reported usage. */ charged_usd: number;
  /** From reported usage only; null when there was none. */ estimated_usd: number | null; outcome: Outcome | null;
}

export function readBudget(env: Env): { limit: number; maxOutput: number } {
  const read = (name: string, fallback: number) => {
    const v = env[name]?.trim() ? Number(env[name]) : fallback;
    if (!Number.isFinite(v) || v <= 0) throw new Error(`${name} must be a number above 0`);
    return v;
  };
  return { limit: read("LIVE_EVAL_BUDGET_USD", DEFAULT_BUDGET_USD), maxOutput: Math.floor(read("LIVE_EVAL_MAX_OUTPUT_TOKENS", DEFAULT_MAX_OUTPUT)) };
}

/** The higher of the built-in price and any set by hand, so that a setting cannot make requests look cheaper than list price. */
function cost(model: string, u: Usage, env: Env): number | null {
  const known = [estimateCostUsd(model, u, {}), estimateCostUsd(model, u, env)].filter((x): x is number => x !== null);
  return known.length ? Math.max(...known) : null;
}
export const worstCase = (a: Asked, env: Env): number | null =>
  // Input counted as cache writes, the most expensive kind.
  cost(a.model, { input: 0, cacheRead: 0, cacheWrite: Math.ceil(a.bytes / BYTES_PER_TOKEN), output: a.maxOutput }, env);

export class Budget {
  readonly entries: Entry[] = [];
  readonly refusals: { test: string; at: string; reason: string }[] = [];
  /** Why no more requests may start. Once set it stays set. */
  stopped: string | null = null;
  /** The test that the next requests belong to. */
  test = "none";
  private failures = 0;
  constructor(readonly limit: number, private readonly env: Env = {}) {}

  get settled() { return this.entries.reduce((s, e) => s + (e.state === "settled" ? e.charged_usd : 0), 0); }
  get inFlight() { return this.entries.reduce((s, e) => s + (e.state === "in_flight" ? e.reserved_usd : 0), 0); }
  get open() { return this.entries.filter((e) => e.state === "in_flight").length; }
  stop(reason: string) { this.stopped ??= reason; }

  /** Called once for every single request, including any repeat of an earlier one. */
  reserve(a: Asked, host: string): { ok: true; n: number } | { ok: false; reason: string } {
    if (!this.stopped) {
      const usd = worstCase(a, this.env);
      const used = this.settled + this.inFlight;
      if (!(a.bytes > 0) || !(a.maxOutput > 0)) this.stop("The request has no size or output limit, so its cost cannot be bounded.");
      else if (a.bytes / BYTES_PER_TOKEN > MAX_INPUT_TOKENS) this.stop(`The request may exceed ${MAX_INPUT_TOKENS} input tokens, for which no price is known.`);
      else if (usd === null) this.stop(`The price of "${a.model}" is not known. Set LLM_PRICE_INPUT and LLM_PRICE_OUTPUT (USD per million tokens).`);
      else if (used + usd > this.limit + 1e-12) this.stop(`The next request could cost $${usd.toFixed(4)}. With $${this.settled.toFixed(4)} charged and $${this.inFlight.toFixed(4)} reserved, that would exceed the $${this.limit} limit.`);
      else {
        const n = this.entries.length + 1;
        this.entries.push({ ...a, n, test: this.test, host, at: new Date().toISOString(), reserved_usd: usd, state: "in_flight", charged_usd: usd, estimated_usd: null, outcome: null });
        return { ok: true, n };
      }
    }
    this.refusals.push({ test: this.test, at: new Date().toISOString(), reason: this.stopped! });
    return { ok: false, reason: this.stopped! };
  }

  settle(n: number, o: Outcome) {
    const e = this.entries[n - 1];
    if (!e || e.state === "settled") return;
    e.state = "settled";
    e.outcome = o;
    if (o.usage) {
      // A dated version of the requested model costs what the model does. Any other needs a list price of its own, or keeps the reservation.
      const served = o.model ?? e.model;
      const same = served === e.model || served.startsWith(`${e.model}-`);
      e.estimated_usd = same ? cost(e.model, o.usage, this.env) : estimateCostUsd(served, o.usage, {});
      if (e.estimated_usd !== null) e.charged_usd = e.estimated_usd;
      if (e.charged_usd > e.reserved_usd + 1e-12) this.stop(`Request ${n} cost more than was reserved for it, so the limit can no longer be guaranteed.`);
    }
    if (o.status !== "failed") return;
    const http = o.http_status;
    if (http && http >= 400 && http < 500 && http !== 408 && http !== 429) this.stop(`The provider rejected a request (HTTP ${http}). Check the key, the credit balance and the model.`);
    else if (++this.failures >= 3) this.stop("The provider failed three times.");
  }

  report() {
    const estimated = this.entries.reduce((s, e) => s + (e.estimated_usd ?? 0), 0);
    const charged = this.settled + this.inFlight;
    return {
      limit_usd: this.limit, charged_usd: charged, estimated_usd: estimated,
      /** Held for requests whose real usage is unknown: cancelled, failed or never finished. */ precaution_usd: Math.max(0, charged - estimated),
      requests: this.entries.length, refused: this.refusals.length, stopped: this.stopped, refusals: this.refusals,
      actual_billing_usd: null,
      note: "charged_usd counts against the limit and includes full reservations where usage is unknown. estimated_usd is reported tokens x list prices. Neither is a bill: compare with the provider's usage page.",
    };
  }
}
