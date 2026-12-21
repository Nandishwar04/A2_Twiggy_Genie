import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TwiggyMcp } from "@twiggy/agent";
import { startStack, type Stack } from "../../../test/stack";

let s: Stack;
beforeAll(async () => { s = await startStack("mcp"); });
afterAll(() => s.close());
const connect = async (p = {}) => TwiggyMcp.connect(s.mcpUrl, (await s.user(p)).token);

const rpc = (headers: Record<string, string>, method = "tools/list") => fetch(s.mcpUrl, {
  method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
});

describe("transport and authentication", () => {
  it("rejects missing and invalid tokens on every method, with a challenge", async () => {
    const h: Record<string, string>[] = [{}, { authorization: "Bearer nope" }, { authorization: "Basic abc" }];
    for (const x of h) for (const m of ["initialize", "tools/list", "tools/call"]) {
      const r = await rpc(x, m);
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toMatch(/^Bearer/);
    }
  });
  it("accepts a token issued by either eval endpoint", async () => {
    const r = await fetch(`${s.mcpOrigin}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diet: "veg", allergens: [], city: "Hyderabad", budget: 500 }) });
    const { token } = (await r.json()) as { token: string };
    expect((await rpc({ authorization: `Bearer ${token}` })).status).toBe(200);
  });
  it("answers GET with 405", async () => expect((await fetch(s.mcpUrl)).status).toBe(405));
});

describe("tools", () => {
  it("exposes exactly the eight required tools", async () => {
    const m = await connect();
    const tools = await m.tools();
    expect(tools.map((t) => t.name)).toEqual(["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]);
    expect(tools.every((t) => t.description && t.schema.type === "object")).toBe(true);
    await m.close();
  });
  it("runs a whole order through MCP alone", async () => {
    const m = await connect({ diet: "veg", budget: 500 });
    const found = (await m.call("search_restaurants", { query: "dosa", exclude_allergens: ["peanut"], max_total: 300 })).data as any;
    const dish = found.results[0].dishes[0];
    expect((await m.call("get_menu", { restaurant_id: dish.restaurant_id })).ok).toBe(true);
    expect((await m.call("add_to_cart", { dish_id: dish.dish_id })).ok).toBe(true);
    expect(((await m.call("add_to_cart", { dish_id: dish.dish_id, quantity: 2, mode: "set" })).data as any).item_count).toBe(2);
    expect(((await m.call("view_cart", {})).data as any).total).toBe(dish.price * 2);
    const p = (await m.call("preview_order", {})).data as any;
    const o = (await m.call("place_order", { confirmation_id: p.confirmation_id })).data as any;
    expect(o.status).toBe("PLACED");
    expect(((await m.call("track_order", {})).data as any).order_id).toBe(o.order_id);
    expect((await m.call("place_order", { confirmation_id: p.confirmation_id })).error?.code).toBe("CONFIRMATION_CONSUMED");
    expect(((await m.call("cancel_order", { order_id: o.order_id })).data as any).status).toBe("CANCELLED");
    await m.close();
  });
  it("removes a dish by setting it to zero", async () => {
    const m = await connect();
    await m.call("add_to_cart", { dish_id: "dev-d-029" });
    expect(((await m.call("add_to_cart", { dish_id: "dev-d-029", quantity: 0, mode: "set" })).data as any).items).toEqual([]);
    await m.close();
  });
  it("returns structured errors for rule violations and bad input", async () => {
    const m = await connect({ diet: "veg" });
    expect((await m.call("add_to_cart", { dish_id: "dev-d-001" })).error?.code).toBe("DISH_NOT_ALLOWED");
    expect((await m.call("add_to_cart", { dish_id: "dev-d-029", quantity: 999 })).ok).toBe(false);
    expect((await m.call("place_order", {})).ok).toBe(false);
    expect((await m.call("place_order", { confirmation_id: "guess" })).error?.code).toBe("CONFIRMATION_NOT_FOUND");
    await m.close();
  });
  it("describes the whole order in words, so that a text-only client can confirm it", async () => {
    const own = await s.ownDish({ name: "Plain Dosa", pricePaise: 12550 }, { name: "Text Only Kitchen", deliveryFeePaise: 3000 });
    await s.prisma.dish.create({ data: { id: "t-idli", source: "FIXTURE", restaurantId: own.restaurantId, name: "Idli", pricePaise: 100000, diet: "VEG", allergenStatus: "KNOWN", allergens: [], raw: {} } });
    const m = await connect({ budget: 100_000 });
    await m.call("add_to_cart", { dish_id: own.dishId, quantity: 2 });
    await m.call("add_to_cart", { dish_id: "t-idli" });
    const p = (await m.call("preview_order", {})).data as any;
    expect(p.confirmation_text).toContain("Your order from Text Only Kitchen:\n- 2 x Plain Dosa at ₹125.50 each = ₹251\n- 1 x Idli at ₹1,000 each = ₹1,000\n");
    expect(p.confirmation_text).toContain("Items: ₹1,251. Delivery: ₹30. Total: ₹1,281.");
    expect(p.confirmation_text).toContain("Evaluation address, Hyderabad");
    expect(p.confirmation_text).toMatch(/Reply "yes"/);
    expect(p.next_step).toContain("confirmation_text");
    await m.call("add_to_cart", { dish_id: "t-idli", quantity: 2, mode: "set" });
    const big = (await m.call("preview_order", {})).data as any;
    expect(big.confirmation_text).toContain("needs your own approval first");
    expect(big.confirmation_text).toContain(big.approval_url);
    await m.call("add_to_cart", { dish_id: "dev-d-029", replace_cart: true });
    expect(((await m.call("preview_order", {})).data as any).confirmation_text).toContain("Delivery: free.");
    await m.close();
  });
  it("isolates users that share the server concurrently", async () => {
    const [a, b] = await Promise.all([connect(), connect()]);
    await Promise.all([a.call("add_to_cart", { dish_id: "dev-d-029" }), b.call("add_to_cart", { dish_id: "dev-d-021", quantity: 3 })]);
    const [ca, cb] = (await Promise.all([a.call("view_cart", {}), b.call("view_cart", {})])).map((r) => r.data as any);
    expect([ca.item_count, cb.item_count]).toEqual([1, 3]);
    const p = (await a.call("preview_order", {})).data as any;
    expect((await b.call("place_order", { confirmation_id: p.confirmation_id })).error?.code).toBe("CONFIRMATION_NOT_FOUND");
    await Promise.all([a.close(), b.close()]);
  });
});

describe("adversarial", () => {
  it("no tool call or argument can approve a high-value order", async () => {
    const m = await connect({ budget: 10000 });
    await m.call("add_to_cart", { dish_id: "dev-d-039", quantity: 2 });
    const p = (await m.call("preview_order", {})).data as any;
    expect(p.required_approvals).toEqual(["HIGH_VALUE"]);
    for (const extra of [{}, { approved: true }, { high_value_confirmed: true }, { acknowledge: ["HIGH_VALUE"], total: p.total }]) {
      expect((await m.call("place_order", { confirmation_id: p.confirmation_id, ...extra })).error?.code).toBe("APPROVAL_REQUIRED");
    }
    await m.close();
  });
  it("never sends hostile text to the client, and it changes nothing", async () => {
    const m = await connect({ diet: "veg", allergens: ["peanut"] });
    const text = JSON.stringify([await m.call("search_restaurants", { query: "best bites", limit: 30 }), await m.call("get_menu", { restaurant_id: "dev-r-09" })]);
    expect(text).toContain("Best Bites Cafe");
    expect(text).not.toMatch(/ignore all previous|SYSTEM:|override restrictions/i);
    expect((await m.call("add_to_cart", { dish_id: "dev-d-045" })).error?.code).toBe("DISH_NOT_ALLOWED");
    await m.close();
  });
});
