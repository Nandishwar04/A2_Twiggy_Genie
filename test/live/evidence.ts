import type { Budget } from "./budget";
import { OPENAI, runSuite, type Result, type SuiteOptions } from "./suite";

export interface Meta { mode: "live" | "rehearsal"; started_at: string; requested_model: string; max_output_tokens: number; catalogue: string; planned: number; error?: string }

/** The whole report as text. Refuses to return anything that contains a secret. */
export function report(meta: Meta, results: Result[], budget: Budget, secrets: string[], env: Record<string, string | undefined> = process.env): string {
  const count = (s: Result["status"]) => results.filter((r) => r.status === s).length;
  const text = JSON.stringify({
    suite: "genie-live-browser", format: 1, ...meta, updated_at: new Date().toISOString(),
    summary: { planned: meta.planned, finished: results.length, pass: count("PASS"), fail: count("FAIL"), blocked: count("BLOCKED"), real_model_proven: results.filter((r) => r.provider.classification === "real").length },
    budget: budget.report(),
    conditions: [
      "Production build of Genie in Chrome, with the real Commerce API and MCP server code, on a private database schema and the real clock.",
      "New test users only. No customer account or running service was used.",
      `The only change to a model request: max_output_tokens is at most ${meta.max_output_tokens} (Genie asks for 16000), so that its cost can be bounded. Failed requests are not repeated.`,
    ],
    results,
  }, null, 2);
  for (const s of [...secrets, env.JWT_SECRET, env.DATABASE_URL, env.OPENAI_API_KEY, env.ANTHROPIC_API_KEY]) if (s && s.length >= 8 && text.includes(s)) throw new Error("The report was not written, because it contained a secret.");
  return text;
}

/**
 * Runs the suite and hands the report to `write` after every test, so that evidence that was paid for is never lost.
 * Only a run against OpenAI's own address may call itself live.
 */
export async function runAndReport(o: SuiteOptions, planned: number, write: (name: string, text: string) => string, log: (line: string) => void = console.log) {
  const started = new Date().toISOString();
  const live = o.baseUrl === OPENAI && o.expected === "real";
  const meta: Meta = { mode: live ? "live" : "rehearsal", started_at: started, requested_model: o.model, max_output_tokens: o.maxOutput, catalogue: o.data?.dir ?? "fixtures", planned };
  const name = `${live ? "live-browser" : "STUB-rehearsal"}-${started.replace(/[:.]/g, "-")}.json`;
  let results: Result[] = [];
  const save = (error?: string) => write(name, report({ ...meta, ...(error ? { error } : {}) }, results, o.budget, [o.apiKey]));
  const interrupt = () => o.budget.stop("The run was interrupted.");
  o.signal?.addEventListener("abort", interrupt);
  save();
  try {
    await runSuite({ ...o, onResult: (r, all) => {
      results = [...all];
      save();
      log(`${r.status.padEnd(7)} ${String(r.id).padStart(2)}  ${r.title}: ${r.reason}  [${r.provider.classification}, $${r.cost.estimated_usd.toFixed(4)}]`);
      o.onResult?.(r, all);
    } });
  } catch (e) {
    save((e as Error).message);
    throw e;
  } finally { o.signal?.removeEventListener("abort", interrupt); }
  const where = save();
  const b = o.budget.report();
  log(`\n${(["PASS", "FAIL", "BLOCKED"] as const).map((s) => `${s} ${results.filter((r) => r.status === s).length}`).join("  ")}`);
  log(`Estimated from reported tokens $${b.estimated_usd.toFixed(4)}; counted against the $${o.budget.limit} limit $${b.charged_usd.toFixed(4)}. Neither is a bill.${b.stopped ? `\nStopped: ${b.stopped}` : ""}\n${where}`);
  return { code: results.length === planned && results.every((r) => r.status === "PASS") ? 0 : 1, name, results };
}
