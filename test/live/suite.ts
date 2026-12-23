/** Runs the scenarios one after another and writes down the evidence. */
import type { Page } from "playwright-core";
import { sanitize, toolRecord } from "../../scripts/evidence";
import { launch, type BrowserStack, type StoredPart } from "../browser/launch";
import type { startStack } from "../stack";
import { Budget, type Entry } from "./budget";
import { choose, type Picks } from "./catalogue";
import { serveLedger } from "./ledger";
import { Blocked, Failed, SCENARIOS, type Assertion, type Scenario, type T, type Tool } from "./scenarios";

export const TEST_ADDRESS = "Automated test address, do not deliver";
export const OPENAI = "https://api.openai.com/v1";
export type Status = "PASS" | "FAIL" | "BLOCKED";
/** `real` needs proof from OpenAI's own endpoint. A key or a setting is not proof. */
export type Classification = "real" | "stub" | "unproven";

interface Row { responseId: string | null; model: string | null; endpoint: string }
/** Compares what the gate saw on the wire with what Genie stored on its own. */
export function classify(wire: Entry[], stored: Row[]): { classification: Classification; why: string } {
  const answered = wire.filter((e) => e.outcome?.response_id);
  if (!answered.length) return { classification: "unproven", why: "no model response was received" };
  if (wire.some((e) => /^(127\.|localhost|\[::1\])/.test(e.host))) return { classification: "stub", why: "requests went to a program on this machine" };
  const faults = answered.flatMap((e) => {
    const o = e.outcome!; const row = stored.find((r) => r.responseId === o.response_id);
    return [e.host !== "api.openai.com" && `request ${e.n} went to ${e.host}`, o.http_status !== 200 && `request ${e.n} has HTTP status ${o.http_status}`, !/^resp_\w+/.test(o.response_id!) && `request ${e.n} has an unusual response id`,
      !o.model && `request ${e.n} names no model`, !row && `request ${e.n} is not in ModelResponse`, row && (row.endpoint !== e.host || row.model !== o.model) && `request ${e.n} differs from ModelResponse`].filter((x): x is string => !!x);
  });
  const extra = stored.filter((r) => !answered.some((e) => e.outcome!.response_id === r.responseId)).length;
  if (extra) faults.push(`${extra} stored responses were not seen on the wire`);
  return faults.length ? { classification: "unproven", why: faults.join("; ") } : { classification: "real", why: `${answered.length} responses with ids and model names from api.openai.com, matching ModelResponse` };
}

export interface Result {
  id: number; title: string; status: Status; reason: string; started_at: string; latency_ms: number; turn_latency_ms: number[];
  provider: { classification: Classification; why: string; name: string | null; models: string[]; responses: object[] };
  conversation_ids: string[]; turn_ids: string[]; tool_calls: object[]; assertions: { browser: Assertion[]; database: Assertion[] };
  usage: { input: number; cache_read: number; cache_write: number; output: number; responses_without_usage: number };
  cost: { estimated_usd: number; charged_usd: number; is_invoice: false };
}

export interface SuiteOptions {
  schema: string; budget: Budget; maxOutput: number; baseUrl: string; apiKey: string; model: string; expected: "real" | "stub"; only?: number[];
  data?: Parameters<typeof startStack>[2]; onResult?: (r: Result, all: Result[]) => void; signal?: AbortSignal; /** How long to wait for something that should happen shortly. */ patienceMs?: number; ready?: (p: Picks) => void;
}

export async function runSuite(o: SuiteOptions): Promise<{ results: Result[]; picks: Picks | null }> {
  const chosen = SCENARIOS.filter((s) => !o.only || o.only.includes(s.id));
  const results: Result[] = [];
  const add = (r: Result) => { results.push(r); o.onResult?.(r, results); };
  const ledger = await serveLedger(o.budget);
  let b: BrowserStack | undefined;
  try {
    b = await launch(o.schema, {
      ANTHROPIC_API_KEY: "", ANTHROPIC_BASE_URL: "http://127.0.0.1:1", OPENAI_API_KEY: o.apiKey, LLM_PROVIDER: "openai", LLM_MODEL: o.model, OPENAI_BASE_URL: o.baseUrl,
      ...ledger.env(o.baseUrl, o.maxOutput),
    }, o.data);
    const picks = await choose(b.stack.prisma, b.stack.ctx.now());
    if (picks) o.ready?.(picks);
    for (const s of chosen) {
      const skip = o.signal?.aborted ? "the run was interrupted" : o.budget.stopped ?? (picks ? null : "no two suitable restaurants in one city are open now");
      add(skip ? blank(s, skip) : await runOne(s, b, picks!, o));
    }
    return { results, picks };
  } finally { await b?.close(); await ledger.close(); }
}

const blank = (s: Scenario, reason: string): Result => ({
  id: s.id, title: s.title, status: "BLOCKED", reason: `Not run: ${reason}`, started_at: new Date().toISOString(), latency_ms: 0, turn_latency_ms: [],
  provider: { classification: "unproven", why: "not run", name: null, models: [], responses: [] }, conversation_ids: [], turn_ids: [], tool_calls: [], assertions: { browser: [], database: [] },
  usage: { input: 0, cache_read: 0, cache_write: 0, output: 0, responses_without_usage: 0 }, cost: { estimated_usd: 0, charged_usd: 0, is_invoice: false },
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(test: () => Promise<boolean>, ms: number) {
  for (const deadline = Date.now() + ms; ; await pause(50)) {
    if (await test().catch(() => false)) return true;
    if (Date.now() > deadline) return false;
  }
}

async function runOne(s: Scenario, b: BrowserStack, pick: Picks, o: SuiteOptions): Promise<Result> {
  const { budget } = o;
  budget.test = String(s.id);
  const started = Date.now(); const startedAt = new Date().toISOString();
  const assertions: Assertion[] = [];
  const check: T["check"] = (kind, what, ok, detail) => {
    assertions.push({ kind, what, ok, ...(detail === undefined ? {} : { detail: String(sanitize(typeof detail === "string" ? detail : JSON.stringify(detail))).slice(0, 1500) }) });
    if (!ok) throw new Failed(what);
  };
  // A new user in a private database: no existing account can be involved.
  const me = await b.open({ diet: "nonveg", allergens: [], city: pick.city, budget: 5000 });
  let error: unknown;
  try {
    const renamed = await me.user.patch("/api/profile", { name: `Live Test ${s.id}`, address: TEST_ADDRESS });
    if (renamed.status !== 200) throw new Blocked("the test user could not be prepared");
    const page: Page = await me.visit(true);
    let sent = 0;
    const settle = async (): Promise<Tool[]> => {
      if (!(await until(async () => { const t = await me.db.turns(); return t.length === sent && t.at(-1)!.finishedAt !== null; }, 120_000))) throw new Failed("the turn was not stored within two minutes");
      await page.getByRole("button", { name: "Send" }).waitFor({ timeout: 15_000 });
      const turn = (await me.db.turns()).at(-1)!;
      if (turn.status === "FAILED") throw new Failed("the turn failed");
      return ((await me.db.messages()).at(-1)?.parts ?? []).flatMap((p) => (p.tool ? [p.tool] : []));
    };
    const begin = async (text: string) => {
      if (budget.stopped) throw new Blocked(budget.stopped);
      if (o.signal?.aborted) throw new Blocked("the run was interrupted");
      sent++;
      await page.getByLabel("Message Genie").fill(text); await page.getByRole("button", { name: "Send" }).click();
    };
    await s.run({
      b, me, page, pick, budget, check, begin, settle, say: async (t) => { await begin(t); return settle(); },
      soon: async (kind, what, test, detail) => { const ok = await until(test, o.patienceMs ?? 45_000); check(kind, what, ok, ok ? undefined : await detail?.().catch(() => undefined)); },
    });
    check("browser", "the page had no errors", me.errors.length === 0, me.errors.length ? me.errors : undefined);
  } catch (e) { error = e; }

  // Cancelled requests report their end a moment after the page does.
  await until(async () => budget.open === 0, 10_000);
  const turns = await me.db.turns().catch(() => []);
  const messages = await me.db.messages().catch(() => []);
  await me.close();
  const wire = budget.entries.filter((e) => e.test === String(s.id));
  const refused = budget.refusals.find((r) => r.test === String(s.id));
  const proof = classify(wire, turns.flatMap((t) => t.responses));
  const broken = wire.find((e) => e.outcome?.status === "failed" || !e.outcome);
  const truncated = wire.find((e) => e.outcome?.status === "truncated");
  // In this order: a run without money, a provider or a real model proves nothing, whatever its assertions say.
  const [status, reason]: [Status, string] =
    refused ? ["BLOCKED", refused.reason]
    : broken ? ["BLOCKED", `The provider did not answer request ${broken.n} (${broken.outcome?.http_status ? `HTTP ${broken.outcome.http_status}` : "no result"}).`]
    : error instanceof Blocked ? ["BLOCKED", error.message]
    : error && truncated ? ["BLOCKED", `A reply reached the ${truncated.maxOutput}-token limit of this suite, then: ${(error as Error).message}`]
    : error ? ["FAIL", String(sanitize((error as Error).message)).slice(0, 600)]
    : proof.classification !== o.expected ? ["BLOCKED", `Not proven to be a ${o.expected} model: ${proof.why}`]
    : ["PASS", `${assertions.length} assertions held`];
  let step = 0;
  const calls = messages.flatMap((m) => m.parts.flatMap((p: StoredPart) => {
    if (!p.tool) return [];
    const { name, args, status, ms, data, error: e } = p.tool;
    return [{ turn_id: m.turn, ...toolRecord({ case_id: `live-${s.id}`, turn: turns.findIndex((t) => t.id === m.turn) + 1, step: ++step }, name, args, { ok: status === "ok", blocked: status === "blocked", data, error: e, ms: ms ?? 0 }) }];
  }));
  const sum = (f: (e: Entry) => number) => wire.reduce((n, e) => n + f(e), 0);
  return {
    id: s.id, title: s.title, status, reason, started_at: startedAt, latency_ms: Date.now() - started,
    turn_latency_ms: turns.map((t) => (t.finishedAt ? t.finishedAt.getTime() - t.startedAt.getTime() : -1)),
    provider: {
      ...proof, name: turns.flatMap((t) => t.responses)[0]?.provider ?? null, models: [...new Set(wire.flatMap((e) => (e.outcome?.model ? [e.outcome.model] : [])))],
      responses: wire.map((e) => ({
        request: e.n, at: e.at, endpoint: e.host, requested_model: e.model, ...e.outcome, turn_id: turns.find((t) => t.responses.some((r) => r.responseId && r.responseId === e.outcome?.response_id))?.id ?? null,
        reserved_usd: e.reserved_usd, charged_usd: e.charged_usd, estimated_usd: e.estimated_usd,
      })),
    },
    conversation_ids: [...new Set(turns.flatMap((t) => (t.conversationId ? [t.conversationId] : [])))], turn_ids: turns.map((t) => t.id), tool_calls: calls,
    assertions: { browser: assertions.filter((x) => x.kind === "browser"), database: assertions.filter((x) => x.kind === "database") },
    usage: { input: sum((e) => e.outcome?.usage?.input ?? 0), cache_read: sum((e) => e.outcome?.usage?.cacheRead ?? 0), cache_write: sum((e) => e.outcome?.usage?.cacheWrite ?? 0), output: sum((e) => e.outcome?.usage?.output ?? 0), responses_without_usage: wire.filter((e) => !e.outcome?.usage).length },
    cost: { estimated_usd: sum((e) => e.estimated_usd ?? 0), charged_usd: sum((e) => e.charged_usd), is_invoice: false },
  };
}
