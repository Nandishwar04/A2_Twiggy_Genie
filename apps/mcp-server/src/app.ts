import express, { type NextFunction, type Request, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { AppError } from "@twiggy/shared";
import { CommerceClient } from "./commerce";
import { createMcpServer } from "./tools";

const rpcError = (res: Response, status: number, code: number, message: string) =>
  res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });

/**
 * Stateless Streamable HTTP: each POST gets its own server instance bound to that
 * request's bearer token, so there is no session that could leak between users.
 */
export function createApp(commerceUrl: string) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    // Browser-based clients such as MCP Inspector. Auth is a bearer header, never a cookie, so any origin is safe.
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Expose-Headers": "mcp-session-id, www-authenticate",
    });
    if (req.method === "OPTIONS") { res.sendStatus(204); return; }
    next();
  });
  app.use(express.json({ limit: "256kb" }));

  app.get("/health", (_req, res) => { res.json({ status: "ok", service: "mcp-server" }); });

  // Convenience: evaluators can get a token from the same origin as /mcp.
  app.post("/api/eval/token", async (req, res) => {
    try {
      const r = await fetch(new URL("/api/eval/token", commerceUrl), {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req.body ?? {}), signal: AbortSignal.timeout(15_000),
      });
      res.status(r.status).json(await r.json());
    } catch { res.status(502).json(new AppError("UPSTREAM_ERROR", "The commerce service is unavailable")); }
  });

  app.post("/mcp", async (req, res) => {
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const deny = (message: string) => {
      res.set("WWW-Authenticate", 'Bearer realm="twiggy", error="invalid_token"');
      rpcError(res, 401, -32001, message);
    };
    if (!token) return deny("Send an Authorization: Bearer <token> header");
    const api = new CommerceClient(commerceUrl, token);
    try {
      await api.request("GET", "/api/auth/me");
    } catch (e) {
      if (e instanceof AppError && e.code === "UNAUTHENTICATED") return deny("Token is invalid or expired");
      return rpcError(res, 502, -32002, "The commerce service is unavailable");
    }
    const server = createMcpServer(api);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all("/mcp", (_req, res) => { res.set("Allow", "POST"); rpcError(res, 405, -32000, "Method not allowed: this server is stateless, use POST"); });

  app.use((err: { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err.status && err.status < 500) rpcError(res, 400, -32700, "Malformed request");
    else { console.error(err); rpcError(res, 500, -32603, "Internal error"); }
  });
  return app;
}
