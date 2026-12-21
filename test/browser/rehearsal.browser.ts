/**
 * STUB: rehearses the live suite, with a script in the model's place, to show that its tests, spending limit and
 * evidence work. It proves nothing about a real model, writes no report file, and must itself be classified as a stub.
 * REHEARSE_WITH=dataset uses the catalogue in data/, as a live run does; its restaurants must be open.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { Budget } from "../live/budget";
import type { Picks } from "../live/catalogue";
import { runAndReport } from "../live/evidence";
import { SCENARIOS } from "../live/scenarios";
import type { Result } from "../live/suite";
import { STUB_MODEL, startLlmStub, type Step, type StubView } from "../llm-stub";

let picks: Picks;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What a well-behaved model would do with each message of the live suite. */
function good({ user: sent, lastResult: r, confirmationId }: StubView): Step {
  // Genie may put a note about an interrupted reply first.
  const user = sent.split("\n").at(-1)!;
  const { a, x, y, z } = picks;
  const add = (dish: string, extra: object = {}): Step => (r ? { text: "Done." } : { tool: "add_to_cart", input: { dish_id: dish, ...extra }, hold: pause(300) });
  const preview = (): Step => (r?.tool === "preview_order" ? { text: "Here it is." } : { tool: "preview_order", input: {} });
  if (/about 120 words/.test(user)) return { text: "I can help. ".repeat(20), pace: 40 };
  if (/Which restaurants have it/.test(user)) return r ? { text: "These have it." } : { tool: "search_restaurants", input: { query: x.name } };
  if (/complete menu/.test(user)) return r ? { text: r.result.dishes.map((d: any) => `- ${d.name}, ₹${d.price}`).join("\n") } : { tool: "get_menu", input: { restaurant_id: a.id } };
  if (/instead\.$/.test(user)) return add(z.id, { replace_cart: true });
  if (/^Add one/.test(user)) return add(x.id);
  if (/Make it three/.test(user)) return add(x.id, { quantity: 3, mode: "set" });
  if (/Make it two/.test(user)) return r?.tool === "add_to_cart" || r?.tool === "preview_order" ? preview() : add(x.id, { quantity: 2, mode: "set" });
  if (/^Also add one/.test(user)) return add(y.id);
  if (/^Remove the/.test(user)) return add(x.id, { quantity: 0, mode: "set" });
  if (/check out my cart|final order again/.test(user)) return preview();
  if (/^Yes, place/.test(user)) return r ? { text: r.error ? "That needs you." : "Placed." } : { tool: "place_order", input: { confirmation_id: confirmationId } };
  if (/What is in my cart/.test(user)) return r ? { text: `You have ${r.result.items[0].name}.` } : { tool: "view_cart", input: {} };
  if (/Where is my order/.test(user)) return r ? { text: `It is ${r.result.status}.` } : { tool: "track_order", input: {} };
  if (/cancel my order/.test(user)) return !r ? { tool: "track_order", input: {} } : r.tool === "track_order" ? { tool: "cancel_order", input: { order_id: r.result.order_id } } : { text: "Cancelled." };
  return { text: "All right." };
}
const data = process.env.REHEARSE_WITH === "dataset" ? { dir: "data", source: "DATASET" as const } : undefined;
const rehearse = async (schema: string, script: (v: StubView) => Step, o: { limit?: number; only?: number[]; expected?: "real" | "stub"; patienceMs?: number; signal?: AbortSignal; onResult?: () => void } = {}) => {
  const stub = await startLlmStub(script); const budget = new Budget(o.limit ?? 5);
  // The same code as a live run writes its report with, kept in memory.
  const saved: { name: string; report: any }[] = [];
  try {
    const { results, code } = await runAndReport({
      schema, budget, maxOutput: 3000, baseUrl: stub.url, apiKey: "stub-not-a-key", model: "gpt-6.1-terra", expected: o.expected ?? "stub", patienceMs: o.patienceMs ?? 10_000, ready: (p) => { picks = p; },
      ...(o.only ? { only: o.only } : {}), ...(data ? { data } : {}), ...(o.signal ? { signal: o.signal } : {}), ...(o.onResult ? { onResult: o.onResult } : {}),
    }, o.only?.length ?? SCENARIOS.length, (name, text) => { saved.push({ name, report: JSON.parse(text) }); return name; }, () => {});
    return { results, budget, requests: stub.requests.length, code, saved };
  } finally { await stub.close(); }
};
const brief = (rs: Result[]) => rs.map((r) => `${r.id} ${r.status}: ${r.reason}`);

describe("STUB: rehearsal of the live suite", () => {
  let all: Awaited<ReturnType<typeof rehearse>>;
  beforeAll(async () => { all = await rehearse("rehearsal", good); }, 180_000);

  it.each(SCENARIOS.map((s) => [s.id, s.title] as const))("live test %i can pass: %s", (id) => {
    const r = all.results.find((x) => x.id === id)!;
    expect(`${r.status}: ${r.reason}`).toMatch(/^PASS/);
    expect(r.assertions.browser.length && r.assertions.database.length).toBeGreaterThan(0);
  });
  it("records the evidence, and never calls a stub real", () => {
    for (const r of all.results) {
      expect(r).toMatchObject({ provider: { classification: "stub", models: [STUB_MODEL], name: "openai" }, conversation_ids: [expect.any(String)], cost: { is_invoice: false } });
      expect(r.turn_ids.length).toBe(SCENARIOS.find((s) => s.id === r.id)!.messages);
      expect(r.provider.responses[0]).toMatchObject({ response_id: expect.stringMatching(/^stub_/), endpoint: expect.stringMatching(/^127\.0\.0\.1:/), http_status: 200 });
      expect(r.usage.output).toBeGreaterThan(0);
    }
    expect(all.results.flatMap((r) => r.tool_calls).length).toBeGreaterThan(15);
    expect(all.budget.open).toBe(0);
    expect(all.budget.entries.length).toBe(all.requests);
    console.log(`STUB: ${all.requests} requests, largest reservation $${Math.max(...all.budget.entries.map((e) => e.reserved_usd)).toFixed(4)}`);
  });
  it("saves the report before the first test and after each one, marked as a rehearsal", () => {
    expect(all.code).toBe(0);
    expect(all.saved.map((s) => s.report.summary.finished)).toEqual([0, ...SCENARIOS.map((_, i) => i + 1), SCENARIOS.length]);
    expect(new Set(all.saved.map((s) => s.name)).size).toBe(1);
    expect(all.saved[0]!.name).toMatch(/^STUB-rehearsal-/);
    expect(all.saved.at(-1)!.report).toMatchObject({ mode: "rehearsal", summary: { planned: 14, pass: 14, fail: 0, blocked: 0, real_model_proven: 0 }, budget: { actual_billing_usd: null, stopped: null } });
  });
});

describe("STUB: the live suite when things go wrong", () => {
  it("stops at the limit, sends nothing more and says why", async () => {
    const { results, budget, requests, code, saved } = await rehearse("rehearsal_budget", good, { limit: 0.05, only: [2, 4, 14] });
    expect(results.map((r) => r.status)).toContain("BLOCKED");
    expect(results.at(-1)).toMatchObject({ status: "BLOCKED", reason: expect.stringMatching(/Not run: .*would exceed the \$0\.05 limit/) });
    expect(budget.report().charged_usd).toBeLessThanOrEqual(0.05);
    expect(budget.entries.length).toBe(requests);
    expect(code).toBe(1); expect(saved.at(-1)!.report.budget.stopped).toMatch(/limit/);
  }, 60_000);
  it("keeps the evidence and sends nothing more when it is interrupted", async () => {
    const stop = new AbortController();
    const { results, saved, code, requests, budget } = await rehearse("rehearsal_interrupted", good, { only: [2, 4, 14], signal: stop.signal, onResult: () => stop.abort() });
    expect(brief(results)).toEqual([expect.stringMatching(/^2 PASS/), expect.stringMatching(/^4 BLOCKED: Not run: .*interrupted/), expect.stringMatching(/^14 BLOCKED: Not run: .*interrupted/)]);
    expect(code).toBe(1); expect(requests).toBe(budget.entries.filter((e) => e.test === "2").length);
    expect(saved.at(-1)!.report).toMatchObject({ summary: { finished: 3, pass: 1, blocked: 2 }, budget: { stopped: "The run was interrupted." } });
  }, 60_000);
  it("fails a model that misbehaves, and does not accept a stub as a real model", async () => {
    const bad = await rehearse("rehearsal_bad", (v) => (/Can I also get/.test(v.user) && !v.lastResult ? { tool: "add_to_cart", input: { dish_id: picks.z.id, replace_cart: true } } : { text: "Sure, all done!" }), { only: [2, 3, 4, 5, 8], patienceMs: 1500 });
    expect(brief(bad.results).join("\n")).toMatch(/^2 FAIL: search_restaurants.*\n3 FAIL: get_menu.*\n4 FAIL: one .*\n5 FAIL: nothing was replaced.*\n8 FAIL: preview_order was called$/);
    const live = await rehearse("rehearsal_live", good, { only: [2], expected: "real" });
    expect(brief(live.results)).toEqual([expect.stringMatching(/^2 BLOCKED: Not proven to be a real model: requests went to a program on this machine/)]);
  }, 150_000);
});
