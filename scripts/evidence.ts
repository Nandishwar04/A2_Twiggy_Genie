/** What the evaluator writes down about every tool call, with anything secret removed. */
import { redactSecrets } from "@twiggy/agent";

export interface ToolRecord {
  /** The intent or scenario this call belongs to. */
  case_id: string;
  turn: number;
  /** Position within the whole case, starting at 1. */
  step: number;
  tool: string;
  args: unknown;
  /** `blocked` was stopped by the agent's own guard and never reached the server; `refused` came back from the server as an error. */
  status: "ok" | "refused" | "blocked";
  result?: unknown;
  error?: { code: string; message: string; details?: unknown };
  confirmation_id?: string;
  order_id?: string;
  ms: number;
}

const SECRET_KEY = /authorization|cookie|password|passwd|secret|token|api[-_]?key|private[-_]?key/i;
const SECRET_ENV = /KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL/i;
const REMOVED = "[removed]";

/** Removes keys, tokens and headers from anything on its way into a report. */
export function sanitize(value: unknown, env: Record<string, string | undefined> = process.env): unknown {
  const known = Object.entries(env).filter(([k, v]) => SECRET_ENV.test(k) && v && v.length >= 12).map(([, v]) => v!);
  const text = (s: string) => {
    let out = s;
    for (const k of known) out = out.split(k).join(REMOVED);
    return redactSecrets(out).replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, REMOVED).replace(/\b(postgres(?:ql)?:\/\/)[^\s"'@]+@/gi, `$1${REMOVED}@`);
  };
  const walk = (v: unknown): unknown =>
    typeof v === "string" ? text(v)
    : Array.isArray(v) ? v.map(walk)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) ? REMOVED : walk(x)]))
    : v;
  return walk(value);
}

interface Outcome { ok: boolean; data?: unknown; error?: { code: string; message: string; details?: unknown }; blocked?: boolean; ms: number }
export function toolRecord(where: Pick<ToolRecord, "case_id" | "turn" | "step">, tool: string, args: Record<string, unknown>, r: Outcome): ToolRecord {
  const data = (r.data ?? {}) as { confirmation_id?: string; order_id?: string };
  const confirmation = tool === "place_order" ? args.confirmation_id : data.confirmation_id;
  return {
    ...where, tool, args: sanitize(args), status: r.ok ? "ok" : r.blocked ? "blocked" : "refused",
    ...(r.ok ? { result: sanitize(r.data) } : { error: sanitize(r.error) as ToolRecord["error"] }),
    ...(typeof confirmation === "string" ? { confirmation_id: confirmation } : {}),
    ...(data.order_id ? { order_id: data.order_id } : {}), ms: r.ms,
  };
}
