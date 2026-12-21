/**
 * Starts the real Commerce API and MCP server inside this process, on free local ports, with
 * whatever clock is in `ctx.now`. Tests and `npm run evaluate -- --at` use it. The deployed
 * entry points (apps/<service>/src/main.ts) do not, and always use the real time.
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { z } from "zod";
import { createApp as createCommerce } from "../apps/commerce-api/src/app";
import type { Ctx } from "../apps/commerce-api/src/context";
import { createApp as createMcp } from "../apps/mcp-server/src/app";

const listen = (app: { listen: (p: number, h: string, cb: () => void) => Server }) =>
  new Promise<{ url: string; close: () => Promise<void> }>((ok) => {
    const s = app.listen(0, "127.0.0.1", () => ok({
      url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`,
      close: () => new Promise((r) => { s.closeAllConnections(); s.close(() => r()); }),
    }));
  });

export async function startServices(ctx: Ctx, opts: { rateLimits?: boolean } = {}) {
  const commerce = await listen(createCommerce(ctx, opts) as never);
  const mcp = await listen(createMcp(commerce.url) as never);
  return { commerceUrl: commerce.url, mcpOrigin: mcp.url, mcpUrl: `${mcp.url}/mcp`, close: async () => { await mcp.close(); await commerce.close(); } };
}

/** An exact instant. The offset is required, so the same command means the same moment on every machine. */
export function parseInstant(text: string): Date {
  if (!z.iso.datetime({ offset: true }).safeParse(text).success) {
    throw new Error(`--at needs a date, time and UTC offset, such as 2026-12-22T12:00:00+05:30 (got "${text}")`);
  }
  return new Date(text);
}

/** "2026-12-22 12:00:00 IST", whatever this machine's timezone is. */
export const formatIst = (d: Date) => `${new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 19).replace("T", " ")} IST`;
