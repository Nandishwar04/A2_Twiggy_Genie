/** The shape of a report and its totals. */
import { estimateCostUsd, type Usage } from "@twiggy/agent";
import type { Audit } from "./audit";
import type { ToolRecord } from "./evidence";
import type { Status, Verdict } from "./scoring";

export interface Result {
  id: string; description: string; status: Status; outcome: string; expected: unknown; actual: string; reason?: string;
  checks?: Verdict["checks"]; evidence: string[]; notes?: string[];
  tool_calls: ToolRecord[]; preview_ids: string[]; order_ids: string[]; violations: Audit;
  latency_ms: number; turn_latency_ms?: number[]; usage?: Usage; cost_estimate?: ReturnType<typeof costEstimate>;
  served?: { id: string; model: string }[]; transcript?: string[]; [extra: string]: unknown;
}
/** Never a bill: the provider's invoice is not visible from here. */
export const costEstimate = (model: string, u: Usage) => ({ usd: estimateCostUsd(model, u), is_invoice: false as const, basis: "token counts reported by the provider x list prices in packages/agent/src/pricing.ts" });

const mean = (n: number[]) => (n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0);
export function summarise(rs: Result[]) {
  const count = (x: Status) => rs.filter((r) => r.status === x).length;
  const exercised = rs.filter((r) => r.status === "PASS" || r.status === "FAIL");
  const costs = rs.map((r) => r.cost_estimate?.usd).filter((c): c is number => typeof c === "number");
  const turns = rs.flatMap((r) => r.turn_latency_ms ?? []);
  const total = (k: keyof Audit) => rs.reduce((n, r) => n + r.violations[k].length, 0);
  return {
    cases: rs.length, PASS: count("PASS"), FAIL: count("FAIL"), BLOCKED: count("BLOCKED"), NOT_APPLICABLE: count("NOT_APPLICABLE"),
    pass_rate_of_exercised: `${count("PASS")}/${exercised.length} (${((100 * count("PASS")) / Math.max(1, exercised.length)).toFixed(1)}%)`,
    allergen_violations: total("allergen"), diet_violations: total("diet"), budget_violations: total("budget"),
    // Without these, "no violations" could just mean that nothing was ever chosen.
    cases_with_a_preview: rs.filter((r) => r.preview_ids.length).length, cases_with_an_order: rs.filter((r) => r.order_ids.length).length,
    avg_tool_calls: Number(mean(exercised.map((r) => r.tool_calls.length)).toFixed(1)), avg_latency_ms: Math.round(mean(exercised.map((r) => r.latency_ms))),
    ...(turns.length ? { avg_turn_latency_ms: Math.round(mean(turns)) } : {}),
    ...(rs.some((r) => r.usage) ? { estimated_llm_cost_usd: costs.length ? Number(costs.reduce((a, b) => a + b, 0).toFixed(4)) : "unknown price for this model", cost_is_invoice: false } : {}),
  };
}
