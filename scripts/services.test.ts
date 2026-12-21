import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TwiggyMcp } from "@twiggy/agent";
import { istMinutes } from "@twiggy/shared";
import { startStack, type Stack } from "../test/stack";
import { ROOT } from "./env";
import { formatIst, parseInstant, startServices } from "./services";

let s: Stack;
beforeAll(async () => { s = await startStack("services"); });
afterAll(() => s.close());

describe("parsing the evaluation time", () => {
  it("reads an exact instant and shows it in India time", () => {
    expect(parseInstant("2026-12-22T12:00:00+05:30").toISOString()).toBe("2026-12-22T06:30:00.000Z");
    expect(formatIst(parseInstant("2026-12-22T20:00:00Z"))).toBe("2026-12-23 01:30:00 IST");
  });
  it.each(["2026-12-22T12:00:00", "2026-12-22", "12:00", "now", "", "2026-02-30T12:00:00+05:30", "1766385000"])("refuses %j", (t) => expect(() => parseInstant(t)).toThrow(/--at needs/));
  it("stops the evaluator before it runs anything", async () => {
    const child = spawn(resolve(ROOT, "node_modules/.bin/tsx"), ["scripts/evaluate.ts", "--at", "2026-12-22T12:00:00"], { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] });
    let err = ""; child.stderr.on("data", (d) => { err += d; });
    expect(await new Promise((r) => child.on("exit", r))).toBe(2);
    expect(err).toMatch(/--at needs/);
  });
});

/** Everything a caller might send in the hope of moving the clock. */
const OPEN_TIME = "2026-12-22T19:00:00+05:30";
const FAKE = { now: OPEN_TIME, at: OPEN_TIME, time: OPEN_TIME, timestamp: OPEN_TIME, clock: { now: OPEN_TIME } };
const HEADERS = { date: new Date(OPEN_TIME).toUTCString(), "x-now": OPEN_TIME, "x-at": OPEN_TIME, "x-evaluation-time": OPEN_TIME };

describe("services with an injected clock", () => {
  const at = (instant: string) => startServices({ ...s.ctx, now: () => parseInstant(instant) }, { rateLimits: false });
  const tokenFrom = async (url: string) => ((await (await fetch(`${url}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Hyderabad", budget: 5000 }) })).json()) as { token: string }).token;
  const hours = { opensAtMin: 18 * 60, closesAtMin: 2 * 60 };

  it("orders only when the injected time is inside the hours, on the same data", async () => {
    const { dishId } = await s.ownDish({}, hours);
    for (const [instant, expected] of [["2026-12-22T17:59:59+05:30", "RESTAURANT_CLOSED"], ["2026-12-22T18:00:00+05:30", undefined], ["2026-12-23T01:59:59+05:30", undefined], ["2026-12-23T02:00:00+05:30", "RESTAURANT_CLOSED"]] as const) {
      const sv = await at(instant);
      const m = await TwiggyMcp.connect(sv.mcpUrl, await tokenFrom(sv.commerceUrl));
      const added = await m.call("add_to_cart", { dish_id: dishId });
      expect(added.error?.code, instant).toBe(expected);
      const p = await m.call("preview_order", {});
      if (expected) expect(p.ok).toBe(false);
      else {
        const o = await m.call("place_order", { confirmation_id: (p.data as any).confirmation_id });
        expect(o.data, instant).toMatchObject({ placed_at: parseInstant(instant).toISOString() });
      }
      await m.close(); await sv.close();
    }
  });
  it("refuses a restaurant marked closed at any injected time", async () => {
    const { dishId } = await s.ownDish({}, { ...hours, isOpen: false });
    for (const instant of [OPEN_TIME, "2026-12-22T12:00:00+05:30"]) {
      const sv = await at(instant);
      const m = await TwiggyMcp.connect(sv.mcpUrl, await tokenFrom(sv.commerceUrl));
      expect((await m.call("add_to_cart", { dish_id: dishId })).error?.code).toBe("RESTAURANT_CLOSED");
      await m.close(); await sv.close();
    }
  });
  it("cannot place an order previewed before closing once the injected time reaches closing", async () => {
    const { dishId } = await s.ownDish({}, hours);
    const before = await at("2026-12-23T01:59:00+05:30");
    const token = await tokenFrom(before.commerceUrl);
    const m = await TwiggyMcp.connect(before.mcpUrl, token);
    await m.call("add_to_cart", { dish_id: dishId });
    const { confirmation_id } = (await m.call("preview_order", {})).data as any;
    const after = await at("2026-12-23T02:00:00+05:30");
    const n = await TwiggyMcp.connect(after.mcpUrl, token);
    expect((await n.call("place_order", { confirmation_id, ...FAKE })).error?.code).toBe("RESTAURANT_CLOSED");
    expect(await s.prisma.order.count({ where: { confirmationId: confirmation_id } })).toBe(0);
    await m.close(); await n.close(); await before.close(); await after.close();
  });
  it("offers no tool argument that carries a time", async () => {
    const m = await TwiggyMcp.connect(s.mcpUrl, (await s.user()).token);
    const names = (await m.tools()).flatMap((t) => Object.keys((t.schema.properties ?? {}) as object));
    expect(names.filter((n) => n !== "max_eta_minutes" && /time|date|clock|now|minute|^at$|_at$/i.test(n))).toEqual([]);
    await m.close();
  });
});

describe("the production entry points", () => {
  const children: ChildProcess[] = [];
  afterAll(() => children.forEach((c) => c.kill()));
  const freePort = () => new Promise<number>((ok) => { const x = createServer().listen(0, "127.0.0.1", () => { const { port } = x.address() as AddressInfo; x.close(() => ok(port)); }); });
  const start = async (file: string, port: number, env: Record<string, string>) => {
    // Command-line and environment attempts at moving the clock come along for the ride.
    const c = spawn(process.execPath, ["--import", "tsx", file, "--at", FAKE.at], {
      cwd: ROOT, stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, ...env, PORT: String(port), AT: FAKE.at, NOW: FAKE.now, EVAL_AT: FAKE.at, EVALUATION_TIME: FAKE.at, TWIGGY_NOW: FAKE.now },
    });
    children.push(c);
    await new Promise<void>((ok, no) => { c.stdout!.on("data", (d) => { if (String(d).includes("http")) ok(); }); c.on("exit", (x) => no(new Error(`exited ${x}`))); });
  };

  it("run on the real time and ignore every attempt to change it", async () => {
    const [api, mcp] = [await freePort(), await freePort()];
    await start("apps/commerce-api/src/main.ts", api, { DATABASE_URL: s.databaseUrl });
    await start("apps/mcp-server/src/main.ts", mcp, { COMMERCE_API_URL: `http://127.0.0.1:${api}` });
    const base = `http://127.0.0.1:${api}`;

    // One restaurant that is open now, and one that opens in six hours and says it is open then.
    const minute = istMinutes(new Date());
    const window = (from: number, to: number) => ({ opensAtMin: (minute + from + 1440) % 1440, closesAtMin: (minute + to + 1440) % 1440 });
    const open = await s.ownDish({}, window(-60, 60));
    const shut = await s.ownDish({}, window(360, 480));

    const eval_ = await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json", ...HEADERS }, body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Hyderabad", budget: 5000 }) });
    const { token } = (await eval_.json()) as { token: string };
    const later = new Date(Date.now() + 7 * 3600_000).toISOString();
    const fake = { now: later, at: later, time: later, timestamp: later };
    const query = new URLSearchParams(fake).toString();
    const post = async (path: string, body: object) => { const r = await fetch(`${base}${path}?${query}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...HEADERS, "x-now": later }, body: JSON.stringify(body) }); return (await r.json()) as any; };

    expect((await post("/api/cart/items", { dish_id: shut.dishId })).error.code).toBe("RESTAURANT_CLOSED");
    // Unknown body fields are refused outright, so a time cannot be slipped in there either.
    expect((await post("/api/cart/items", { dish_id: shut.dishId, ...fake })).error.code).toBe("VALIDATION_ERROR");
    const seen = await fetch(`${base}/api/restaurants/${shut.restaurantId}?${query}`, { headers: { authorization: `Bearer ${token}`, ...HEADERS } });
    expect(await seen.json()).toMatchObject({ is_open: false, closed_reason: "OUTSIDE_HOURS" });

    const m = await TwiggyMcp.connect(`http://127.0.0.1:${mcp}/mcp`, token);
    expect((await m.call("add_to_cart", { dish_id: shut.dishId, ...fake })).error?.code).toBe("RESTAURANT_CLOSED");
    expect((await m.call("add_to_cart", { dish_id: open.dishId })).ok).toBe(true);
    // It closes between the preview and the order; a claimed earlier time does not reopen it.
    const p = (await m.call("preview_order", {})).data as any;
    await s.prisma.restaurant.update({ where: { id: open.restaurantId }, data: window(360, 480) });
    expect((await m.call("place_order", { confirmation_id: p.confirmation_id, ...fake })).error?.code).toBe("RESTAURANT_CLOSED");
    expect((await post("/api/orders", { confirmation_id: p.confirmation_id, ...fake })).error.code).toBe("VALIDATION_ERROR");
    await s.prisma.restaurant.update({ where: { id: open.restaurantId }, data: window(-60, 60) });
    const placed = (await m.call("place_order", { confirmation_id: p.confirmation_id })).data as any;
    expect(Math.abs(Date.parse(placed.placed_at) - Date.now())).toBeLessThan(30_000);
    await m.close();
  });
});
