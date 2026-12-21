/**
 * npm run test:live             plan only: checks the setup, sends nothing, costs nothing
 * npm run test:live -- --live   the real thing: SPENDS OPENAI CREDITS, up to LIVE_EVAL_BUDGET_USD
 */
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createPrisma } from "@twiggy/database";
import { OpenAiProvider, estimateCostUsd } from "@twiggy/agent";
import { ROOT } from "../../scripts/env";
import { loadDirectory } from "../../scripts/importer";
import { formatIst } from "../../scripts/services";
import { Budget, readBudget, worstCase } from "./budget";
import { chooseFromFiles } from "./catalogue";
import { runAndReport } from "./evidence";
import { SCENARIOS } from "./scenarios";
import { OPENAI } from "./suite";

const newest = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((t, f) =>
  f.name === "node_modules" || f.name === ".next" || f.name === "test" || f.name.endsWith(".tsbuildinfo") || f.name === "next-env.d.ts" ? t : Math.max(t, f.isDirectory() ? newest(resolve(dir, f.name)) : statSync(resolve(dir, f.name)).mtimeMs), 0);

async function main(): Promise<number> {
  const { values: args } = parseArgs({ options: { live: { type: "boolean", default: false }, only: { type: "string" }, data: { type: "string", default: "dataset" } } });
  const { limit, maxOutput } = readBudget(process.env);
  const only = args.only?.split(",").map(Number);
  if (only?.some((n) => !SCENARIOS.some((s) => s.id === n))) throw new Error(`--only takes test numbers from 1 to ${SCENARIOS.length}, such as --only 1,8`);
  if (args.data !== "dataset" && args.data !== "fixtures") throw new Error("--data is dataset or fixtures");
  const data = args.data === "dataset" ? { dir: "data", source: "DATASET" as const } : { dir: "fixtures", source: "FIXTURE" as const };
  const key = process.env.OPENAI_API_KEY ?? "";
  const model = process.env.LLM_MODEL || new OpenAiProvider(undefined, {} as never).model;
  const built = resolve(ROOT, "apps/genie/.next/BUILD_ID");
  const perRequest = worstCase({ model, bytes: 20_000, maxOutput }, process.env);

  // None of these sends anything to OpenAI. Whether the key works is only known once a request is paid for.
  const problems: string[] = [];
  const need = (ok: boolean, what: string, fix: string) => { console.log(`${ok ? "ok     " : "MISSING"}  ${what}`); if (!ok) problems.push(fix); };
  need(!!key, "OPENAI_API_KEY is set (not checked with OpenAI)", "Set OPENAI_API_KEY in .env.");
  need(estimateCostUsd(model, { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }) !== null, `price of ${model} is known`, "Set LLM_PRICE_INPUT and LLM_PRICE_OUTPUT (USD per million tokens). Without a price the limit cannot be enforced, so nothing is sent.");
  need(perRequest !== null && perRequest <= limit, `one request fits into the $${limit} limit`, "Raise LIVE_EVAL_BUDGET_USD or lower LIVE_EVAL_MAX_OUTPUT_TOKENS.");
  need(existsSync(built) && statSync(built).mtimeMs > Math.max(newest(resolve(ROOT, "apps/genie")), newest(resolve(ROOT, "packages"))), "Genie is built from the present code", "Run `npm run build`.");
  need(process.env.CHROME_PATH ? existsSync(process.env.CHROME_PATH) : ["/Applications/Google Chrome.app", "/opt/google/chrome/chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"].some(existsSync), "Chrome is installed", "Install Chrome, or set CHROME_PATH.");
  let loaded: ReturnType<typeof loadDirectory> | null = null; try { loaded = loadDirectory(resolve(ROOT, data.dir), data.source); } catch { /* reported below */ }
  const found = !!loaded?.dishes.length;
  need(found, `${data.dir}/ holds a catalogue`, `Put the dataset into ${data.dir}/, or use --data fixtures.`);
  // The same choice the run will make, so that a closed city is noticed before anything is paid for.
  const picks = loaded && chooseFromFiles(loaded, new Date());
  need(!!picks, picks ? `suitable restaurants are open now: ${picks.a.name} and ${picks.b.name}, ${picks.city}` : "suitable restaurants are open now", "Run it while the restaurants are open (most: 10:00 to 23:00 India time), or use --data fixtures.");
  const db = createPrisma(process.env.TEST_DATABASE_URL);
  need(await db.$queryRaw`SELECT 1`.then(() => true, () => false).finally(() => db.$disconnect()), "Postgres answers", "Run `npm run db:start`.");

  const chosen = SCENARIOS.filter((s) => !only || only.includes(s.id));
  console.log(`\n${chosen.map((s) => `${String(s.id).padStart(2)}  ${s.title} (${s.messages} message${s.messages === 1 ? "" : "s"})`).join("\n")}`);
  console.log(`\nModel ${model}, at most ${maxOutput} output tokens per request. ${data.dir}/ catalogue. ${formatIst(new Date())}.`);
  console.log(`Hard limit $${limit} for this run. A typical request reserves about $${perRequest?.toFixed(3) ?? "?"} until its real usage is known.`);
  if (problems.length) { console.log(`\nNot ready:\n${problems.map((p) => `- ${p}`).join("\n")}`); return 1; }
  if (!args.live) { console.log("\nDRY RUN: nothing was sent and nothing was spent. Add --live to run it for real."); return 0; }

  const stop = new AbortController();
  // Ctrl+C ends the test that is running, and still writes the report.
  process.once("SIGINT", () => { console.log("\nStopping. No more requests will be sent."); stop.abort(); });
  mkdirSync(resolve(ROOT, "reports"), { recursive: true });
  const write = (name: string, text: string) => { const file = resolve(ROOT, "reports", name); writeFileSync(file, text); return file; };
  console.log("\nLIVE: this spends OpenAI credits.\n");
  return (await runAndReport({
    schema: "live", budget: new Budget(limit, process.env), maxOutput, baseUrl: OPENAI, apiKey: key, model, expected: "real", only, data, signal: stop.signal,
  }, chosen.length, write)).code;
}
main().then((code) => { process.exitCode = code; }, (e: Error) => { console.error(e.message); process.exitCode = 1; });
