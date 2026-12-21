/** One evaluation user: their own token, MCP connection and a direct view of their orders. */
import type { PrismaClient } from "@twiggy/database";
import { TwiggyMcp } from "@twiggy/agent";
import type { Profile } from "./intents";
import { toolRecord, type ToolRecord } from "./evidence";

/** Read from the database, so that checking the result does not depend on what a tool reports. */
export const ordersOf = (prisma: PrismaClient, userId: string) => prisma.order.findMany({ where: { userId }, include: { confirmation: true }, orderBy: { createdAt: "asc" } });
export type StoredOrder = Awaited<ReturnType<typeof ordersOf>>[number];
export const userIdOf = (token: string) => (JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as { sub: string }).sub;

export async function openSession(prisma: PrismaClient, urls: { api: string; mcp: string }, p: Profile, caseId = "") {
  const r = await fetch(`${urls.api}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
  const { token } = (await r.json()) as { token?: string };
  if (!token) throw new Error(`eval token failed: HTTP ${r.status}`);
  const mcp = await TwiggyMcp.connect(urls.mcp, token);
  const records: ToolRecord[] = [];
  return {
    mcp, records,
    call: async (name: string, a: Record<string, unknown> = {}) => {
      const started = Date.now();
      const result = await mcp.call(name, a);
      records.push(toolRecord({ case_id: caseId, turn: 1, step: records.length + 1 }, name, a, { ...result, ms: Date.now() - started }));
      return result;
    },
    orders: () => ordersOf(prisma, userIdOf(token)),
  };
}
export type Session = Awaited<ReturnType<typeof openSession>>;
