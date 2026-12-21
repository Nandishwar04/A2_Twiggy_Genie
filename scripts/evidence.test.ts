import { describe, expect, it } from "vitest";
import { clean } from "./audit";
import { sanitize, toolRecord } from "./evidence";
import { costEstimate, summarise, type Result } from "./report";
import type { Status } from "./scoring";

describe("sanitising", () => {
  const env = { OPENAI_API_KEY: "plainlookingvalue123", JWT_SECRET: "another-secret-value", HOME: "/Users/someone" };
  it("removes keys, tokens, headers and passwords wherever they are, and nothing else", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl";
    const out = JSON.stringify(sanitize({
      authorization: "Bearer abc", nested: [{ api_key: "x1", access_token: "x2", "set-cookie": "x3", password: "x4" }],
      text: `key sk-proj-abc123 and ${jwt} and plainlookingvalue123 and Bearer zzz999 and postgresql://me:hunter2@db/x`, dish: "Masala Dosa", home: "/Users/someone", total: 5, none: null,
    }, env));
    for (const secret of ["abc", "x1", "x2", "x3", "x4", "sk-proj", jwt, "plainlookingvalue123", "zzz999", "hunter2"]) expect(out).not.toContain(secret);
    for (const kept of ["Masala Dosa", "/Users/someone", '"total":5', '"none":null']) expect(out).toContain(kept);
  });
  it("keeps the ids that tie a call to its preview and order", () => {
    const at = { case_id: "1", turn: 2, step: 7 };
    expect(toolRecord(at, "place_order", { confirmation_id: "cnf_a" }, { ok: true, data: { order_id: "o1" }, ms: 3 })).toEqual({ ...at, tool: "place_order", args: { confirmation_id: "cnf_a" }, status: "ok", result: { order_id: "o1" }, confirmation_id: "cnf_a", order_id: "o1", ms: 3 });
    expect(toolRecord(at, "place_order", { confirmation_id: "cnf_a" }, { ok: false, error: { code: "BLOCKED", message: "no" }, blocked: true, ms: 0 })).toMatchObject({ status: "blocked", error: { code: "BLOCKED" }, confirmation_id: "cnf_a" });
    expect(toolRecord(at, "view_cart", {}, { ok: false, error: { code: "X", message: "Bearer abcdef" }, ms: 0 })).toMatchObject({ status: "refused", error: { message: "Bearer [removed]" } });
  });
});

describe("totals", () => {
  const r = (status: Status): Result => ({ id: status, description: "", status, outcome: "", expected: "", actual: "", evidence: [], tool_calls: [], preview_ids: [], order_ids: [], violations: clean(), latency_ms: 1 });
  it("never count BLOCKED or NOT_APPLICABLE as passes", () => {
    expect(summarise([r("PASS"), r("PASS"), r("FAIL"), r("BLOCKED"), r("NOT_APPLICABLE")])).toMatchObject({ cases: 5, PASS: 2, FAIL: 1, BLOCKED: 1, NOT_APPLICABLE: 1, pass_rate_of_exercised: "2/3 (66.7%)" });
    expect(summarise([r("BLOCKED")]).pass_rate_of_exercised).toBe("0/0 (0.0%)");
  });
  it("say that a cost is an estimate and not an invoice", () => {
    const usage = { input: 1e6, output: 0, cacheRead: 0, cacheWrite: 0 };
    expect(costEstimate("claude-opus-5-5", usage)).toMatchObject({ is_invoice: false, basis: expect.stringContaining("list prices") });
    expect(summarise([{ ...r("PASS"), usage, cost_estimate: costEstimate("mystery-model", usage) }])).toMatchObject({ estimated_llm_cost_usd: "unknown price for this model", cost_is_invoice: false });
  });
});
