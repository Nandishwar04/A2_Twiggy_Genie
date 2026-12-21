import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { TwiggyMcp } from "@twiggy/agent";
import { startStack, type Stack } from "../../../test/stack";

let s: Stack;
beforeAll(async () => { s = await startStack("hours"); });
afterAll(() => s.close());
afterEach(() => { s.clock.offsetMs = 0; });

const DAY = { opensAtMin: 10 * 60, closesAtMin: 23 * 60 };
const EVENING = { opensAtMin: 18 * 60, closesAtMin: 2 * 60 };
const code = (r: { status: number; body: any }) => (r.status < 300 ? "OK" : r.body.error.code);
const addAt = async (time: string, dishId: string) => { s.clock.at(time); return code(await (await s.user()).add(dishId)); };

describe("adding to the cart", () => {
  it.each([
    ["before opening", DAY, "09:59:59", "RESTAURANT_CLOSED"], ["exactly at opening", DAY, "10:00:00", "OK"], ["within hours", DAY, "15:00", "OK"],
    ["in the last second", DAY, "22:59:59", "OK"], ["exactly at closing", DAY, "23:00:00", "RESTAURANT_CLOSED"], ["after closing", DAY, "23:30", "RESTAURANT_CLOSED"],
    ["evening-only at noon", EVENING, "12:00", "RESTAURANT_CLOSED"], ["evening-only at opening", EVENING, "18:00:00", "OK"], ["overnight, before midnight", EVENING, "23:59:59", "OK"],
    ["overnight, at midnight", EVENING, "00:00:00", "OK"], ["overnight, last second", EVENING, "01:59:59", "OK"], ["overnight, exactly at closing", EVENING, "02:00:00", "RESTAURANT_CLOSED"],
  ])("%s", async (_name, hours, time, expected) => {
    const { dishId } = await s.ownDish({}, hours);
    expect(await addAt(time, dishId)).toBe(expected);
  });
  it("never accepts orders when is_open is false, whatever the hours", async () => {
    for (const hours of [DAY, EVENING, { opensAtMin: 0, closesAtMin: 0 }, {}]) {
      const { dishId } = await s.ownDish({}, { ...hours, isOpen: false });
      expect(await addAt("20:00", dishId)).toBe("RESTAURANT_CLOSED");
    }
  });
  it("follows is_open alone when the hours are missing", async () => {
    const { dishId } = await s.ownDish();
    for (const time of ["04:00", "12:00", "23:30"]) expect(await addAt(time, dishId)).toBe("OK");
  });
});

describe("closing while someone is ordering", () => {
  it("refuses the preview when the restaurant closes after the cart was made", async () => {
    const { dishId } = await s.ownDish({}, DAY);
    s.clock.at("22:59");
    const u = await s.user();
    expect(code(await u.add(dishId))).toBe("OK");
    s.clock.at("23:00:00");
    expect((await u.get("/api/cart")).body).toMatchObject({ restaurant: { is_open: false }, issues: [{ code: "RESTAURANT_CLOSED" }] });
    const r = await u.post("/api/orders/preview");
    expect(code(r)).toBe("RESTAURANT_CLOSED");
    expect(r.body.error.message).toContain("Its hours are 10:00-23:00 India time");
  });
  it.each([["22:59:00", "22:59:59", "OK"], ["22:59:00", "23:00:00", "RESTAURANT_CLOSED"]])("previewed at %s and placed at %s: %s", async (before, after, expected) => {
    const { dishId } = await s.ownDish({}, DAY);
    s.clock.at(before);
    const u = await s.user();
    await u.add(dishId);
    const p = (await u.post("/api/orders/preview")).body;
    s.clock.at(after);
    expect(code(await u.post("/api/orders", { confirmation_id: p.confirmation_id }))).toBe(expected);
    expect((await u.get("/api/orders")).body.orders).toHaveLength(expected === "OK" ? 1 : 0);
  });
  it("does not let an approval for a large order outlive closing time", async () => {
    const { dishId } = await s.ownDish({ pricePaise: 2500_00 }, EVENING);
    s.clock.at("01:58");
    const u = await s.user();
    await u.add(dishId);
    const p = (await u.post("/api/orders/preview")).body;
    expect(code(await u.post(`/api/confirmations/${p.confirmation_id}/approve`, { acknowledge: ["HIGH_VALUE"], total: p.total }))).toBe("OK");
    s.clock.at("02:00:00");
    expect(code(await u.post("/api/orders", { confirmation_id: p.confirmation_id }))).toBe("RESTAURANT_CLOSED");
  });
});

it("tells an MCP client whether a restaurant is accepting orders, and why not", async () => {
  await s.ownDish({ name: "Moonlight Kulfi" }, EVENING);
  await s.ownDish({ name: "Moonlight Falooda" }, { ...EVENING, isOpen: false });
  const m = await TwiggyMcp.connect(s.mcpUrl, (await s.user()).token);
  const find = async (extra = {}) => ((await m.call("search_restaurants", { query: "moonlight", ...extra })).data as any);
  const status = (r: any) => r.results.map((x: any) => [x.dishes[0].name, x.is_open, x.open_hours, x.closed_reason]).sort();
  s.clock.at("12:00");
  const noon = await find();
  expect(noon.results).toEqual([]);
  expect(noon.excluded.restaurant_closed).toBeGreaterThanOrEqual(2);
  expect(status(await find({ include_closed: true }))).toEqual([["Moonlight Falooda", false, "18:00-02:00", "MARKED_CLOSED"], ["Moonlight Kulfi", false, "18:00-02:00", "OUTSIDE_HOURS"]]);
  s.clock.at("18:00");
  expect(status(await find())).toEqual([["Moonlight Kulfi", true, "18:00-02:00", null]]);
  await m.close();
});
