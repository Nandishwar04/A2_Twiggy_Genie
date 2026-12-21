import { AppError, type ErrorCode } from "@twiggy/shared";

/** Thin client that forwards the caller's own token. The MCP server holds no credentials or secrets. */
export class CommerceClient {
  constructor(private readonly baseUrl: string, private readonly token: string) {}

  async request<T>(method: string, path: string, opts: { body?: unknown; query?: Record<string, unknown> } = {}): Promise<T> {
    const url = new URL(path, this.baseUrl);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v === undefined || v === null || (Array.isArray(v) && !v.length)) continue;
      url.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
    }
    let res: Response;
    let body: unknown;
    try {
      res = await fetch(url, {
        method, signal: AbortSignal.timeout(15_000),
        headers: { authorization: `Bearer ${this.token}`, ...(opts.body !== undefined ? { "content-type": "application/json" } : {}) },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      });
      body = await res.json();
    } catch {
      throw new AppError("UPSTREAM_ERROR", "The commerce service is unavailable, try again shortly");
    }
    if (!res.ok) {
      const e = (body as { error?: { code?: string; message?: string; details?: Record<string, unknown> } }).error;
      throw new AppError((e?.code ?? "UPSTREAM_ERROR") as ErrorCode, e?.message ?? "The commerce service returned an error", e?.details);
    }
    return body as T;
  }
}
