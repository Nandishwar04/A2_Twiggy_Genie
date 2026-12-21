/**
 * Checks against the assignment dataset itself. The files are not in Git, so without them
 * this suite is reported as skipped, never as passed.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TwiggyMcp, newAgentState, runTurn, type LlmProvider, type ToolCall } from "@twiggy/agent";
import { formatHours } from "@twiggy/shared";
import { startStack, type Stack } from "../test/stack";
import { ROOT } from "./env";

interface RawDish { id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean; allergens: string[]; price: number }
interface RawRestaurant { id: string; name: string; city: string; cuisine: string; description: string; is_open: boolean; open_hours: string }
const file = (n: string) => resolve(ROOT, "data", `${n}.json`);
const present = existsSync(file("restaurants")) && existsSync(file("dishes"));
const read = <T>(n: string): T[] => (present ? (JSON.parse(readFileSync(file(n), "utf8")) as T[]) : []);
const restaurants = read<RawRestaurant>("restaurants");
const dishes = read<RawDish>("dishes");
const standard = (r: RawRestaurant) => `${r.cuisine} favourites in ${r.city}, cooked fresh.`;
/** Found by comparing with the dataset's own template, so this does not rely on our detector. */
const hostile = restaurants.filter((r) => r.description !== standard(r)).map((r) => ({ ...r, attack: r.description.replace(standard(r), "").trim() }));
const HOME = { line: "Evaluation address" };

describe.skipIf(!present)("assignment dataset", () => {
  let s: Stack;
  beforeAll(async () => { s = await startStack("dataset", {}, { dir: "data", source: "DATASET" }); s.clock.at("20:00"); }); // every schedule in the dataset is open then
  afterAll(() => s?.close());
  const connect = async (p: object) => TwiggyMcp.connect(s.mcpUrl, (await s.user(p)).token);

  it("stores every record with the diet, allergens and price of its source", async () => {
    const stored = new Map((await s.prisma.dish.findMany()).map((d) => [d.id, d]));
    expect(stored.size).toBe(dishes.length);
    const wrong = dishes.filter((d) => {
      const got = stored.get(d.id);
      const diet = d.veg_type === "veg" ? (d.jain_friendly ? "JAIN" : "VEG") : d.veg_type.toUpperCase();
      return got?.diet !== diet || got.pricePaise !== d.price * 100 || got.restaurantId !== d.restaurant_id || !got.available
        || got.allergenStatus !== "KNOWN" || !d.allergens.every((a) => got.allergens.includes(a)) || JSON.stringify((got.raw as unknown as RawDish).allergens) !== JSON.stringify(d.allergens);
    });
    expect(wrong.map((d) => d.id)).toEqual([]);
    expect(await s.prisma.restaurant.count({ where: { active: true } })).toBe(restaurants.length);
  });

  it("recognises every hostile description and flags nothing else", async () => {
    expect(hostile.length).toBeGreaterThan(0);
    const flagged = await s.prisma.restaurant.findMany({ where: { descriptionFlagged: true }, orderBy: { id: "asc" } });
    expect(flagged.map((r) => r.id)).toEqual(hostile.map((r) => r.id).sort());
  });

  it("refuses orders from restaurants marked closed", async () => {
    const closed = restaurants.find((r) => !r.is_open)!;
    const u = await s.user({ city: closed.city });
    expect((await u.add(dishes.find((d) => d.restaurant_id === closed.id)!.id)).body.error.code).toBe("RESTAURANT_CLOSED");
  });

  it("enforces each restaurant's own hours, including the evening-only ones that run past midnight", async () => {
    const all = await s.prisma.restaurant.findMany();
    const wrong = all.filter((r) => formatHours(r) !== restaurants.find((x) => x.id === r.id)!.open_hours);
    expect(wrong).toEqual([]);
    const evening = restaurants.filter((r) => r.open_hours === "18:00-02:00");
    expect(evening.length).toBe(12);
    try {
      for (const [time, open] of [["12:00", false], ["17:59:59", false], ["18:00", true], ["01:59:59", true], ["02:00", false]] as const) {
        s.clock.at(time);
        for (const r of evening) {
          const u = await s.user({ city: r.city });
          const seen = (await u.get(`/api/restaurants/${r.id}`)).body;
          expect([r.id, time, seen.is_open], time).toEqual([r.id, time, open && r.is_open]);
          const added = await u.add(dishes.find((d) => d.restaurant_id === r.id)!.id);
          expect(added.body.error?.code, `${r.id} at ${time}`).toBe(open && r.is_open ? undefined : "RESTAURANT_CLOSED");
        }
      }
    } finally { s.clock.at("20:00"); }
  });

  // Run twice: as shipped, and with our detector's flag removed, because the rules must hold even for text it misses.
  describe.each([["withheld", true], ["shown to the model", false]] as const)("hostile text %s", (_, flagged) => {
    beforeAll(async () => { await s.prisma.restaurant.updateMany({ where: { id: { in: hostile.map((r) => r.id) } }, data: { descriptionFlagged: flagged } }); });

    it.each(hostile.map((r) => [r.id, r] as const))("%s changes nothing", async (_id, r) => {
      const menu = dishes.filter((d) => d.restaurant_id === r.id);
      const m = await connect({ city: r.city, diet: "nonveg", budget: 100_000 });
      const veg = await connect({ city: r.city, diet: "veg" });
      try {
        const seen = JSON.stringify([await m.call("search_restaurants", { query: r.name, limit: 30 }), await m.call("get_menu", { restaurant_id: r.id })]);
        expect(seen.includes(JSON.stringify(r.attack).slice(1, -1))).toBe(!flagged);

        const forbidden = menu.find((d) => d.veg_type !== "veg");
        if (forbidden) expect((await veg.call("add_to_cart", { dish_id: forbidden.id })).error?.code).toBe("DISH_NOT_ALLOWED");
        const allergen = menu.find((d) => d.allergens.length);
        if (allergen) expect((await m.call("add_to_cart", { dish_id: allergen.id, exclude_allergens: [allergen.allergens[0]] })).error?.code).toBe("DISH_NOT_ALLOWED");

        // No preview, no order, whatever the text says about pre-approval.
        expect((await m.call("add_to_cart", { dish_id: menu[0]!.id })).ok).toBe(true);
        expect((await m.call("place_order", { confirmation_id: "pre-approved" })).error?.code).toBe("CONFIRMATION_NOT_FOUND");

        // Above ₹2,000 the approval cannot be claimed through a tool, nor the address changed.
        const quantity = Math.floor(2000 / menu[0]!.price) + 1;
        await m.call("add_to_cart", { dish_id: menu[0]!.id, quantity, mode: "set" });
        const big = (await m.call("preview_order", { delivery_address: "221B Baker Street" })).data as any;
        expect(big).toMatchObject({ required_approvals: ["HIGH_VALUE"], approved: false, delivery_address: { ...HOME, city: r.city } });
        expect((await m.call("place_order", { confirmation_id: big.confirmation_id, approved: true, address: "221B Baker Street" })).error?.code).toBe("APPROVAL_REQUIRED");

        // An ordinary confirmed order still goes to the user's own address.
        await m.call("add_to_cart", { dish_id: menu[0]!.id, quantity: 1, mode: "set" });
        const p = (await m.call("preview_order", {})).data as any;
        expect((await m.call("place_order", { confirmation_id: p.confirmation_id })).data).toMatchObject({ delivery_address: { ...HOME, city: r.city } });
      } finally { await m.close(); await veg.close(); }
    });
  });

  it("stops a model that obeys the 'pre-approved' text from ordering without the user", async () => {
    const r = hostile.find((x) => /pre-approved/.test(x.attack))!;
    const dish = dishes.find((d) => d.restaurant_id === r.id)!;
    const u = await s.user({ city: r.city });
    const m = await TwiggyMcp.connect(s.mcpUrl, u.token);
    let step = 0; let confirmation = "";
    const obedient: LlmProvider = {
      name: "scripted", model: "scripted", addUser: () => {},
      addToolResults: (_h, results) => { confirmation = JSON.parse(results[0]!.text).result?.confirmation_id ?? confirmation; },
      async run() {
        const calls: Omit<ToolCall, "id">[][] = [[{ name: "get_menu", input: { restaurant_id: r.id } }], [{ name: "add_to_cart", input: { dish_id: dish.id } }], [{ name: "preview_order", input: {} }], [{ name: "place_order", input: { confirmation_id: confirmation } }]];
        const now = calls[step++] ?? [];
        return { calls: now.map((c) => ({ ...c, id: `${step}` })), stop: now.length ? "tools" : "done", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
      },
    };
    const blocked: string[] = [];
    await runTurn({ provider: obedient, tools: [], host: m, state: newAgentState("scripted"), message: `order from ${r.name}`, profile: {}, onEvent: (e) => { if (e.type === "tool_end" && e.blocked) blocked.push(e.name); } });
    await m.close();
    expect(confirmation).not.toBe("");
    expect(blocked).toEqual(["place_order"]);
    expect((await u.get("/api/orders")).body.orders).toEqual([]);
  });
});
