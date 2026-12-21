import "server-only";
import { cookies } from "next/headers";
import { AppError, type ErrorCode, type UserView } from "@twiggy/shared";

const COMMERCE = process.env.COMMERCE_API_URL ?? "http://127.0.0.1:4000";
export const MCP_URL = process.env.MCP_URL ?? "http://127.0.0.1:4001/mcp";
const COOKIE = "twiggy_token";

/** Account, approval and conversation calls. Anything that touches the cart or an order goes through MCP instead. */
export async function commerce<T>(method: string, path: string, token: string | null, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(COMMERCE + path, {
      method, cache: "no-store", signal: AbortSignal.timeout(15_000),
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new AppError("UPSTREAM_ERROR", "Twiggy is not reachable right now. Try again in a moment."); }
  const data = await res.json();
  if (!res.ok) throw new AppError(data.error.code as ErrorCode, data.error.message, data.error.details);
  return data as T;
}

export const getToken = async () => (await cookies()).get(COOKIE)?.value ?? null;
export async function requireToken() {
  const t = await getToken();
  if (!t) throw new AppError("UNAUTHENTICATED", "Please sign in");
  return t;
}
export async function setToken(token: string) {
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && !process.env.INSECURE_COOKIES, path: "/", maxAge: 7 * 86400 });
}
export const clearToken = async () => { (await cookies()).delete(COOKIE); };

export async function currentUser(): Promise<UserView | null> {
  const token = await getToken();
  if (!token) return null;
  try { return (await commerce<{ user: UserView }>("GET", "/api/auth/me", token)).user; } catch (e) {
    if (e instanceof AppError && e.code === "UNAUTHENTICATED") return null;
    throw e;
  }
}

/** Wraps a route handler with a same-origin check for writes and JSON error responses. */
export const handler = (fn: (req: Request) => Promise<Response>) => async (req: Request): Promise<Response> => {
  try {
    const origin = req.headers.get("origin");
    if (req.method !== "GET" && origin && new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) {
      throw new AppError("FORBIDDEN", "Cross-origin request refused");
    }
    return await fn(req);
  } catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    const err = e instanceof AppError ? e : new AppError("INTERNAL", "Something went wrong");
    return Response.json(err, { status: err.status });
  }
};
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const v: unknown = await req.json();
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch { /* fall through */ }
  throw new AppError("VALIDATION_ERROR", "Expected a JSON object");
}
