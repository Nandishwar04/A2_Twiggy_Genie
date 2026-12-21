import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { Budget, readBudget, worstCase, type Asked, type Entry, type Outcome } from "./budget";
import { report } from "./evidence";
import { serveLedger } from "./ledger";
import { classify } from "./suite";

const MODEL = "gpt-6.1-terra";
const asked: Asked = { model: MODEL, bytes: 8000, maxOutput: 3000 };
const EACH = (4000 * 1.25 + 3000 * 5) / 1e6;
const done = (o: Partial<Outcome> = {}): Outcome => ({ status: "completed", http_status: 200, response_id: "resp_1", model: MODEL, request_id: "req_1", usage: { input: 1000, cacheRead: 0, cacheWrite: 0, output: 100 }, latency_ms: 5, first_byte_ms: 1, ...o });

describe("the spending limit", () => {
  it("reads its settings and refuses nonsense", () => {
    expect(readBudget({})).toEqual({ limit: 0.25, maxOutput: 3000 });
    expect(readBudget({ LIVE_EVAL_BUDGET_USD: "0.1", LIVE_EVAL_MAX_OUTPUT_TOKENS: "500" })).toEqual({ limit: 0.1, maxOutput: 500 });
    for (const v of ["0", "-1", "lots", "Infinity"]) expect(() => readBudget({ LIVE_EVAL_BUDGET_USD: v })).toThrow(/LIVE_EVAL_BUDGET_USD/);
  });
  it("counts requests that are still running, and never lets the total pass the limit", () => {
    const b = new Budget(EACH * 2.5);
    expect(worstCase(asked, {})).toBeCloseTo(EACH, 10);
    expect([b.reserve(asked, "h").ok, b.reserve(asked, "h").ok]).toEqual([true, true]);
    expect(b.inFlight).toBeCloseTo(EACH * 2, 10);
    expect(b.reserve(asked, "h")).toEqual({ ok: false, reason: expect.stringMatching(/would exceed the \$.* limit/) });
  });
  it("stays stopped, says why, and records every refusal", () => {
    const b = new Budget(EACH * 1.5); b.test = "8";
    b.reserve(asked, "h"); b.reserve(asked, "h"); b.settle(1, done());
    // There is room again, but a run that hit its limit does not carry on by itself.
    expect(b.reserve(asked, "h").ok).toBe(false);
    expect(b.report()).toMatchObject({ requests: 1, refused: 2, stopped: expect.stringMatching(/limit/), actual_billing_usd: null, refusals: [{ test: "8" }, { test: "8" }] });
  });
  it("frees what a request did not use, and allows the exact limit", () => {
    const b = new Budget(EACH * 2);
    b.reserve(asked, "h"); b.settle(1, done());
    expect(b.settled).toBeCloseTo(0.0015, 10); expect(b.inFlight).toBe(0);
    const c = new Budget(EACH); expect(c.reserve(asked, "h").ok).toBe(true);
  });
  it("keeps the whole reservation when the usage is unknown", () => {
    const b = new Budget(1);
    for (const o of [done({ status: "cancelled", usage: null }), done({ status: "failed", http_status: 500, usage: null }), done({ model: "something-else" })]) { const r = b.reserve(asked, "h"); if (r.ok) b.settle(r.n, o); }
    b.reserve(asked, "h"); // never answered
    expect(b.report()).toMatchObject({ charged_usd: expect.closeTo(EACH * 4, 10), estimated_usd: 0, precaution_usd: expect.closeTo(EACH * 4, 10) });
  });
  it("prices a dated version of the model, ignores a second answer, and never goes below list price", () => {
    const b = new Budget(1, { LLM_PRICE_INPUT: "0.0001", LLM_PRICE_OUTPUT: "0.0001" });
    b.reserve(asked, "h"); b.settle(1, done({ model: `${MODEL}-2026-12-01` })); b.settle(1, done({ usage: null }));
    expect(b.entries[0]).toMatchObject({ reserved_usd: expect.closeTo(EACH, 10), estimated_usd: expect.closeTo(0.0015, 10), charged_usd: expect.closeTo(0.0015, 10) });
  });
  it("sends nothing when the cost cannot be bounded", () => {
    for (const [a, why] of [[{ ...asked, model: "mystery" }, /price of "mystery" is not known/], [{ ...asked, maxOutput: NaN }, /cannot be bounded/], [{ ...asked, bytes: 900_000 }, /input tokens/]] as const) {
      const b = new Budget(100); expect(b.reserve(a, "h")).toEqual({ ok: false, reason: expect.stringMatching(why) }); expect(b.entries).toEqual([]);
    }
    expect(new Budget(100, { LLM_PRICE_INPUT: "3", LLM_PRICE_OUTPUT: "9" }).reserve({ ...asked, model: "mystery" }, "h").ok).toBe(true);
  });
  it("stops when a request cost more than reserved, when the key is rejected, and after three outages", () => {
    const over = new Budget(1); over.reserve(asked, "h"); over.settle(1, done({ usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 9000 } }));
    expect(over.stopped).toMatch(/more than was reserved/);
    const key = new Budget(1); key.reserve(asked, "h"); key.settle(1, done({ status: "failed", http_status: 401, usage: null }));
    expect(key.stopped).toMatch(/HTTP 401/);
    const out = new Budget(1);
    for (let i = 1; i <= 3; i++) { expect(out.stopped).toBeNull(); out.reserve(asked, "h"); out.settle(i, done({ status: "failed", http_status: i === 2 ? null : 429, usage: null })); }
    expect(out.stopped).toMatch(/three times/);
  });
});

describe("the gate, inside another process", () => {
  /** Runs a script with the gate loaded, against an upstream that counts what reaches it. */
  async function gated(script: string, o: { limit?: number; status?: number; ledger?: string } = {}) {
    const hits: { retry?: unknown; max: number }[] = [];
    const upstream = createServer(async (q, s) => {
      let raw = ""; for await (const c of q) raw += c;
      hits.push({ max: JSON.parse(raw || "{}").max_output_tokens });
      if (o.status) { s.writeHead(o.status, { "content-type": "application/json" }); return void s.end('{"error":{"message":"no"}}'); }
      s.writeHead(200, { "content-type": "text/event-stream", "x-request-id": "req_x" });
      const r = { id: "resp_x", object: "response", model: MODEL, output: [] };
      s.write(`data: ${JSON.stringify({ type: "response.created", response: r })}\n\n`);
      if (raw.includes("HANG")) return;
      s.end(`data: ${JSON.stringify({ type: "response.completed", response: { ...r, status: "completed", usage: { input_tokens: 100, output_tokens: 10, input_tokens_details: { cached_tokens: 40, cache_write_tokens: 20 } } } })}\n\n`);
    });
    await new Promise<void>((ok) => upstream.listen(0, "127.0.0.1", ok));
    const url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    const budget = new Budget(o.limit ?? 1); const ledger = await serveLedger(budget);
    const p = spawn(process.execPath, ["--input-type=module", "-e", script], { cwd: import.meta.dirname, env: { PATH: process.env.PATH, ...ledger.env(url, 3000), ...(o.ledger ? { LIVE_GATE_LEDGER: o.ledger } : {}), UP: url } });
    let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
    await new Promise((r) => p.on("close", r));
    await ledger.close(); upstream.closeAllConnections(); await new Promise((r) => upstream.close(r));
    return { out: out.trim(), hits, budget };
  }
  const sdk = 'import OpenAI from "openai"; const c = new OpenAI({ apiKey: "k", baseURL: process.env.UP }); const ask = (input = "hi", o) => c.responses.stream({ model: "gpt-6.1-terra", input, max_output_tokens: 16000 }, o).finalResponse().then((r) => r.id, (e) => `${e.status}:${e.code}`);';

  it("meters the real SDK, caps the output, and reads usage from the reply", async () => {
    const { out, hits, budget } = await gated(`${sdk} console.log(await ask());`);
    expect([out, hits]).toEqual(["resp_x", [{ max: 3000 }]]);
    expect(budget.entries).toEqual([expect.objectContaining({ state: "settled", maxOutput: 3000, outcome: expect.objectContaining({ status: "completed", response_id: "resp_x", model: MODEL, request_id: "req_x", http_status: 200, usage: { input: 40, cacheRead: 40, cacheWrite: 20, output: 10 } }) })]);
  });
  it("holds back requests that no longer fit, also when they start together", async () => {
    const { out, hits, budget } = await gated(`${sdk} console.log((await Promise.all([ask(), ask(), ask(), ask()])).sort().join());`, { limit: 0.032 });
    expect(out).toBe("400:live_budget,400:live_budget,resp_x,resp_x");
    expect(hits).toHaveLength(2); expect(budget.report().charged_usd).toBeLessThanOrEqual(0.032);
  });
  it("does not let the SDK repeat a failed request", async () => {
    for (const status of [500, 429]) { const { hits, budget } = await gated(`${sdk} console.log(await ask());`, { status }); expect(hits).toHaveLength(1); expect(budget.entries[0]).toMatchObject({ outcome: { status: "failed", http_status: status }, charged_usd: budget.entries[0]!.reserved_usd }); }
  });
  it("keeps the reservation of a request that was cancelled", async () => {
    const { budget } = await gated(`${sdk} const a = new AbortController(); setTimeout(() => a.abort(), 300); console.log(await ask("HANG", { signal: a.signal }).catch(() => "cancelled")); await new Promise((r) => setTimeout(r, 200));`);
    expect(budget.entries[0]).toMatchObject({ state: "settled", outcome: { status: "cancelled", response_id: "resp_x", usage: null }, charged_usd: budget.entries[0]!.reserved_usd });
  });
  it("sends nothing without a ledger, and nothing anywhere else", async () => {
    const { out, hits } = await gated(`${sdk} console.log(await ask());`, { ledger: "http://127.0.0.1:1/x" });
    expect([out, hits]).toEqual(["400:live_gate", []]);
    expect((await gated('for (const u of ["https://example.com/", "https://api.openai.com/v1/responses"]) console.log(await fetch(u, { method: "POST", body: "{}" }).catch((e) => e.message));')).out).toBe("The live gate does not allow requests to example.com.\nThe live gate does not allow requests to api.openai.com.");
  });
});

describe("evidence", () => {
  const entry = (o: Partial<Entry> = {}, x: Partial<Outcome> = {}): Entry => ({ ...asked, n: 1, test: "1", host: "api.openai.com", at: "", reserved_usd: 1, state: "settled", charged_usd: 1, estimated_usd: 1, outcome: done(x), ...o });
  const row = { responseId: "resp_1", model: MODEL, endpoint: "api.openai.com" };
  it("calls a run real only when the wire and the database agree that OpenAI answered", () => {
    expect(classify([entry()], [row]).classification).toBe("real");
    expect(classify([entry({ host: "127.0.0.1:9" })], [{ ...row, endpoint: "127.0.0.1:9" }]).classification).toBe("stub");
    const unproven: [Entry[], (typeof row)[]][] = [
      [[], []], [[], [row]], [[entry({ outcome: null })], [row]], [[entry()], []], [[entry({}, { model: null })], [row]], [[entry({}, { response_id: "stub_1" })], [{ ...row, responseId: "stub_1" }]],
      [[entry({ host: "proxy.example" })], [{ ...row, endpoint: "proxy.example" }]], [[entry()], [{ ...row, model: "other" }]], [[entry()], [row, { ...row, responseId: "resp_2" }]],
    ];
    for (const [w, s] of unproven) expect(classify(w, s).classification).toBe("unproven");
  });
  it("never writes a report that contains a secret", () => {
    const meta = { mode: "live" as const, started_at: "", requested_model: MODEL, max_output_tokens: 1, catalogue: "data", planned: 0 };
    expect(JSON.parse(report(meta, [], new Budget(1), ["sk-very-secret"], {})).summary.pass).toBe(0);
    expect(() => report({ ...meta, error: "bad key sk-very-secret" }, [], new Budget(1), ["sk-very-secret"], {})).toThrow(/contained a secret/);
  });
});
