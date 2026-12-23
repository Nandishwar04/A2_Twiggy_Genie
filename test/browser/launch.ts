/**
 * Drives the production build of Genie in the Chrome that is already installed, against the real Commerce API
 * and MCP server on a private database schema. The browser may not leave this machine. Which model Genie talks
 * to is up to the caller: see harness.ts (never a real one) and ../live (a real one, with a spending limit).
 */
import { spawn } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, type Page } from "playwright-core";
import { ROOT } from "../../scripts/env";
import { startStack } from "../stack";

const freePort = () => new Promise<number>((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)); }); });

/** Every variable that decides which model answers. All are required, so that nothing is picked up from .env by accident. */
export interface ModelEnv { ANTHROPIC_API_KEY: string; OPENAI_API_KEY: string; LLM_PROVIDER: string; LLM_MODEL: string; OPENAI_BASE_URL: string; ANTHROPIC_BASE_URL: string; NODE_OPTIONS: string; [extra: string]: string }

export interface StoredPart { kind: string; text?: string; tool?: { name: string; args: Record<string, unknown>; status: string; ms?: number; data?: unknown; error?: { code: string; message: string; details?: Record<string, unknown> } } }

export async function launch(schema: string, model: ModelEnv, data?: Parameters<typeof startStack>[2]) {
  const stack = await startStack(schema, { ORDER_STAGE_SECONDS: "3600" }, data);
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const genie = spawn(process.execPath, [resolve(ROOT, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: resolve(ROOT, "apps/genie"), stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env, NODE_ENV: "production", COMMERCE_API_URL: stack.commerceUrl, MCP_URL: stack.mcpUrl,
      // The values in .env do not override these, even when they are empty.
      ...model, NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  let log = "";
  for (const s of [genie.stdout, genie.stderr]) s.on("data", (d) => { log += d; });
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
  const close = async () => { await browser.close(); genie.kill(); await stack.close(); };
  for (const deadline = Date.now() + 30_000; !(await fetch(`${url}/login`).then((r) => r.ok, () => false)); await sleep(100)) {
    if (Date.now() > deadline || genie.exitCode !== null) { await close(); throw new Error(`Genie did not start. Run \`npm run build\` first.\n${log}`); }
  }

  /** A new user, signed in, with the page's uncaught errors collected. */
  const open = async (profile: Parameters<typeof stack.user>[0] = {}) => {
    const user = await stack.user(profile);
    const id = (await user.get("/api/auth/me")).body.user.id as string;
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addCookies([{ name: "twiggy_token", value: user.token, url }]);
    await context.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
    const errors: string[] = [];
    const tab = async (): Promise<Page> => {
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      return page;
    };
    /** The page opens on the food. Tests that talk to Genie open its panel first, as a person would. */
    const visit = async (genie = false) => { const page = await tab(); await page.goto(url); await page.getByText("Loading your cart…").waitFor({ state: "hidden" }); if (genie) await openGenie(page); return page; };
    const db = {
      cart: async () => (await stack.prisma.cartItem.findMany({ where: { cart: { userId: id } }, orderBy: { addedAt: "asc" } })).map((i) => [i.dishId, i.quantity]),
      cartVersion: async () => (await stack.prisma.cart.findUniqueOrThrow({ where: { userId: id } })).version,
      orders: () => stack.prisma.order.findMany({ where: { userId: id }, include: { events: { orderBy: { at: "asc" } } }, orderBy: { createdAt: "asc" } }),
      confirmations: () => stack.prisma.confirmation.findMany({ where: { userId: id }, orderBy: { createdAt: "asc" } }),
      turns: () => stack.prisma.turn.findMany({ where: { userId: id }, include: { responses: { orderBy: { at: "asc" } } }, orderBy: { startedAt: "asc" } }),
      messages: async () => (((await stack.prisma.conversation.findFirst({ where: { userId: id }, orderBy: { updatedAt: "desc" } }))?.state as { messages?: { id: string; turn: string; role: string; parts: StoredPart[] }[] } | undefined)?.messages ?? []),
    };
    return { user, id, context, errors, tab, visit, db, close: () => context.close() };
  };
  return { stack, url, open, close, log: () => log };
}
export type BrowserStack = Awaited<ReturnType<typeof launch>>;
export type Session = Awaited<ReturnType<BrowserStack["open"]>>;

export const openGenie = async (p: Page) => { await p.getByRole("button", { name: "Ask Genie", exact: true }).click(); await p.getByLabel("Message Genie").waitFor(); };
export const closeGenie = (p: Page) => p.getByRole("button", { name: "Close Genie" }).click();
export const side = (p: Page) => p.getByRole("complementary", { name: "Cart and order" });
export const card = (p: Page) => side(p).getByRole("region", { name: "Order preview" });
export const tracking = (p: Page) => side(p).getByRole("region", { name: "Order tracking" });
export const chat = (p: Page) => p.getByRole("log", { name: "Conversation" });
