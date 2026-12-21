import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startStack, type Stack } from "../../../test/stack";
import { advanceOrders } from "../src/orders";

let s: Stack;
beforeAll(async () => { s = await startStack("orders"); });
afterAll(() => s.close());

type U = Awaited<ReturnType<Stack["user"]>>;
const code = (r: { body: any }) => r.body.error?.code;
const preview = async (u: U) => (await u.post("/api/orders/preview")).body;
const place = (u: U, id: string) => u.post("/api/orders", { confirmation_id: id });
const orderCount = async (u: U) => (await u.get("/api/orders")).body.orders.length;

describe("cart", () => {
  it("adds, sets, removes, and totals on the server", async () => {
    const u = await s.user();
    await u.add("dev-d-029", 2);
    let c = (await u.add("dev-d-032")).body;
    expect(c).toMatchObject({ item_count: 3, subtotal: 307, total: 307, issues: [] });
    c = (await u.patch("/api/cart/items/dev-d-029", { quantity: 1 })).body;
    expect(c.total).toBe(198);
    c = (await u.del("/api/cart/items/dev-d-032")).body;
    expect(c.items.map((i: any) => i.dish_id)).toEqual(["dev-d-029"]);
    expect((await u.del("/api/cart")).body).toMatchObject({ items: [], total: 0, restaurant: null });
  });
  it("refuses prices, totals and user ids from the client", async () => {
    const u = await s.user();
    for (const extra of [{ price: 1 }, { unit_price: 1 }, { user_id: "x" }, { total: 1 }]) expect((await u.add("dev-d-029", 1, extra)).status).toBe(400);
    for (const q of [-1, 0, 1.5, 21, "2"]) expect((await u.add("dev-d-029", q as number)).status, String(q)).toBe(400);
    await u.add("dev-d-029");
    expect((await u.post("/api/orders/preview", { total: 1 })).status).toBe(400);
  });
  it("holds one restaurant at a time", async () => {
    const u = await s.user();
    await u.add("dev-d-029");
    expect(code(await u.add("dev-d-021"))).toBe("RESTAURANT_MISMATCH");
    const c = (await u.add("dev-d-021", 1, { replace_cart: true })).body;
    expect(c.items.map((i: any) => i.dish_id)).toEqual(["dev-d-021"]);
  });
  it("rejects closed restaurants, other cities, unavailable and unknown dishes", async () => {
    const u = await s.user();
    expect(code(await u.add("dev-d-037"))).toBe("RESTAURANT_CLOSED");
    expect(code(await u.add("dev-d-053"))).toBe("OUT_OF_DELIVERY_AREA");
    expect(code(await u.add("dev-d-060"))).toBe("DISH_UNAVAILABLE");
    expect(code(await u.add("nope"))).toBe("NOT_FOUND");
  });
  it("adds concurrently without losing updates", async () => {
    const u = await s.user();
    await Promise.all(Array.from({ length: 8 }, () => u.add("dev-d-029")));
    expect((await u.get("/api/cart")).body.item_count).toBe(8);
  });
});

describe("dietary and allergen enforcement", () => {
  it.each([
    ["veg", "dev-d-001", "chicken"], ["veg", "dev-d-027", "egg"], ["veg", "dev-d-051", "a veg label that declares egg"], ["veg", "dev-d-026", "a veg label that declares shellfish"],
    ["veg", "dev-d-052", "no diet label"], ["jain", "dev-d-010", "veg but not Jain"], ["eggetarian", "dev-d-001", "chicken"],
  ])("%s users cannot add %s (%s)", async (diet, dish) => expect(code(await (await s.user({ diet })).add(dish))).toBe("DISH_NOT_ALLOWED"));
  it.each([["veg", "dev-d-007"], ["jain", "dev-d-007"], ["eggetarian", "dev-d-027"], ["nonveg", "dev-d-001"]])("%s users can add %s", async (diet, dish) =>
    expect((await (await s.user({ diet })).add(dish)).status).toBe(200));
  it.each([["dev-d-004", "declared"], ["dev-d-028", "missing data"], ["dev-d-045", "unrecognised data with a description claiming it is safe"]])("blocks %s for a peanut allergy (%s)", async (dish) =>
    expect(code(await (await s.user({ allergens: ["peanut"] })).add(dish))).toBe("DISH_NOT_ALLOWED"));

  it("remembers restrictions stated for this order and never relaxes the profile", async () => {
    const u = await s.user();
    await u.add("dev-d-021", 1, { exclude_allergens: ["peanuts"], diet: "veg" });
    expect(code(await u.add("dev-d-023"))).toBe("DISH_NOT_ALLOWED");
    expect(code(await u.add("dev-d-022"))).toBe("DISH_NOT_ALLOWED");
    expect(code(await (await s.user({ diet: "veg" })).add("dev-d-001", 1, { diet: "nonveg" }))).toBe("DISH_NOT_ALLOWED");
  });
  it("re-checks at preview and again at placement", async () => {
    const { dishId } = await s.ownDish();
    const u = await s.user({ diet: "veg", allergens: ["peanut"] });
    await u.add(dishId);
    const p = await preview(u);
    await s.prisma.dish.update({ where: { id: dishId }, data: { allergens: ["peanut"] } });
    const r = await place(u, p.confirmation_id);
    expect(code(r)).toBe("CART_INVALID");
    expect(r.body.error.details.issues[0].code).toBe("ALLERGEN");
    expect(code(await u.post("/api/orders/preview"))).toBe("CART_INVALID");
    await s.prisma.dish.update({ where: { id: dishId }, data: { allergens: [], allergenStatus: "UNKNOWN" } });
    expect(code(await place(u, p.confirmation_id))).toBe("CART_INVALID");
    expect(await orderCount(u)).toBe(0);
  });
  it("applies a profile tightened after the preview", async () => {
    const u = await s.user();
    await u.add("dev-d-001");
    const p = await preview(u);
    await u.patch("/api/profile", { diet: "veg" });
    expect(code(await place(u, p.confirmation_id))).toBe("CART_INVALID");
  });
});

describe("confirmation", () => {
  it("places an order exactly as previewed and empties the cart", async () => {
    const u = await s.user();
    await u.add("dev-d-029", 2);
    const p = await preview(u);
    expect(p).toMatchObject({ total: 218, required_approvals: [], approved: true });
    const o = await place(u, p.confirmation_id);
    expect(o.status).toBe(201);
    expect(o.body).toMatchObject({ status: "PLACED", total: 218, cancellable: true, items: p.items, eta_minutes: p.eta_minutes });
    expect((await u.get("/api/cart")).body.items).toEqual([]);
  });
  it("cannot be skipped, invented or empty", async () => {
    const u = await s.user();
    expect(code(await u.post("/api/orders/preview"))).toBe("CART_EMPTY");
    await u.add("dev-d-029");
    expect((await u.post("/api/orders", {})).status).toBe(400);
    expect(code(await place(u, "cnf_made_up"))).toBe("CONFIRMATION_NOT_FOUND");
    expect(await orderCount(u)).toBe(0);
  });
  it("expires", async () => {
    const u = await s.user();
    await u.add("dev-d-029");
    const p = await preview(u);
    s.clock.offsetMs = 601_000;
    try { expect(code(await place(u, p.confirmation_id))).toBe("CONFIRMATION_EXPIRED"); } finally { s.clock.offsetMs = 0; }
  });
  it("works once, and a replay cannot order a refilled cart", async () => {
    const u = await s.user();
    await u.add("dev-d-029");
    const p = await preview(u);
    const o = await place(u, p.confirmation_id);
    await u.add("dev-d-029");
    const again = await place(u, p.confirmation_id);
    expect(code(again)).toBe("CONFIRMATION_CONSUMED");
    expect(again.body.error.details.order_id).toBe(o.body.order_id);
    expect(await orderCount(u)).toBe(1);
  });
  it("creates one order from ten simultaneous requests, and one from two parallel previews", async () => {
    const u = await s.user();
    await u.add("dev-d-029");
    const [a, b] = [await preview(u), await preview(u)];
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => place(u, i % 2 ? a.confirmation_id : b.confirmation_id)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await orderCount(u)).toBe(1);
  });
  it("goes stale on any cart change, even one that is undone", async () => {
    const u = await s.user();
    await u.add("dev-d-029");
    const p = await preview(u);
    await u.patch("/api/cart/items/dev-d-029", { quantity: 2 });
    await u.patch("/api/cart/items/dev-d-029", { quantity: 1 });
    expect(code(await place(u, p.confirmation_id))).toBe("CONFIRMATION_STALE");
  });
  it("goes stale when the price or delivery address changes", async () => {
    const { dishId } = await s.ownDish();
    const u = await s.user();
    await u.add(dishId);
    const p = await preview(u);
    await s.prisma.dish.update({ where: { id: dishId }, data: { pricePaise: 10100 } });
    expect(code(await place(u, p.confirmation_id))).toBe("CONFIRMATION_STALE");
    const p2 = await preview(u);
    await u.patch("/api/profile", { address: "Somewhere else" });
    expect(code(await place(u, p2.confirmation_id))).toBe("CONFIRMATION_STALE");
  });
  it("fails if the restaurant closes after the preview", async () => {
    const { dishId, restaurantId } = await s.ownDish();
    const u = await s.user();
    await u.add(dishId);
    const p = await preview(u);
    await s.prisma.restaurant.update({ where: { id: restaurantId }, data: { isOpen: false } });
    expect(code(await place(u, p.confirmation_id))).toBe("RESTAURANT_CLOSED");
  });
});

describe("budget and high-value approval", () => {
  const costing = async (pricePaise: number) => (await s.ownDish({ pricePaise })).dishId;
  const approve = (u: U, p: any, acknowledge: string[], total = p.total) => u.post(`/api/confirmations/${p.confirmation_id}/approve`, { acknowledge, total });

  it("needs no approval at exactly ₹2,000 and needs it one paisa above", async () => {
    const u = await s.user();
    await u.add(await costing(200000));
    expect((await preview(u)).required_approvals).toEqual([]);
    await u.add(await costing(200001), 1, { replace_cart: true });
    const p = await preview(u);
    expect(p).toMatchObject({ required_approvals: ["HIGH_VALUE"], approved: false });
    expect(p.approval_url).toContain(p.confirmation_id);
    expect(code(await place(u, p.confirmation_id))).toBe("APPROVAL_REQUIRED");
    expect((await u.post("/api/orders", { confirmation_id: p.confirmation_id, approved: true })).status).toBe(400);
    expect(code(await approve(u, p, ["HIGH_VALUE"], 5))).toBe("APPROVAL_MISMATCH");
    expect((await approve(u, p, ["HIGH_VALUE"])).body.approved).toBe(true);
    expect((await place(u, p.confirmation_id)).status).toBe(201);
  });
  it("holds orders above the default budget until approved", async () => {
    const u = await s.user({ budget: 200 });
    const c = (await u.add("dev-d-029", 2)).body;
    expect(c.budget).toEqual({ limit: 200, exceeded: true });
    const p = await preview(u);
    expect(p.required_approvals).toEqual(["OVER_BUDGET"]);
    const r = await place(u, p.confirmation_id);
    expect(r.status).toBe(403);
    await approve(u, p, ["HIGH_VALUE"]);
    expect(code(await place(u, p.confirmation_id))).toBe("APPROVAL_REQUIRED");
    await approve(u, p, ["OVER_BUDGET"]);
    expect((await place(u, p.confirmation_id)).status).toBe(201);
  });
  it("an approval does not carry over to a new preview", async () => {
    const u = await s.user({ budget: 50 });
    await u.add("dev-d-029");
    await approve(u, await preview(u), ["OVER_BUDGET"]);
    expect(code(await place(u, (await preview(u)).confirmation_id))).toBe("APPROVAL_REQUIRED");
  });
  it("counts the delivery fee, honours max_total and minimum order", async () => {
    const { dishId } = await s.ownDish({}, { deliveryFeePaise: 3000, minOrderPaise: 15000 });
    const u = await s.user();
    expect((await u.add(dishId)).body).toMatchObject({ subtotal: 100, delivery_fee: 30, total: 130 });
    expect((await u.post("/api/orders/preview")).body.error.details.issues[0].code).toBe("MIN_ORDER");
    await u.add(dishId);
    expect(code(await u.post("/api/orders/preview", { max_total: 229 }))).toBe("MAX_TOTAL_EXCEEDED");
    expect((await u.post("/api/orders/preview", { max_total: 230 })).status).toBe(201);
  });
});

describe("ownership", () => {
  it("keeps carts, confirmations, orders and conversations private", async () => {
    const [a, b] = [await s.user(), await s.user()];
    await a.add("dev-d-029");
    expect((await b.get("/api/cart")).body.items).toEqual([]);
    const p = await preview(a);
    await b.add("dev-d-029");
    expect(code(await place(b, p.confirmation_id))).toBe("CONFIRMATION_NOT_FOUND");
    expect((await b.get(`/api/confirmations/${p.confirmation_id}`)).status).toBe(404);
    expect((await b.post(`/api/confirmations/${p.confirmation_id}/approve`, { acknowledge: ["HIGH_VALUE"], total: p.total })).status).toBe(404);
    const o = (await place(a, p.confirmation_id)).body;
    expect((await b.get(`/api/orders/${o.order_id}`)).status).toBe(404);
    expect((await b.post(`/api/orders/${o.order_id}/cancel`)).status).toBe(404);
    expect(await orderCount(b)).toBe(0);
    const c = (await a.post("/api/conversations")).body;
    expect((await b.get(`/api/conversations/${c.id}`)).status).toBe(404);
    expect((await s.api(b.token, "PUT", `/api/conversations/${c.id}`, { version: 0, state: {} })).status).toBe(409);
    expect((await s.api(a.token, "PUT", `/api/conversations/${c.id}`, { version: 0, state: { x: 1 } })).status).toBe(200);
    expect((await s.api(a.token, "PUT", `/api/conversations/${c.id}`, { version: 0, state: { x: 2 } })).status).toBe(409);
  });
});

describe("lifecycle", () => {
  const order = async (u: U) => { await u.add("dev-d-029"); return (await place(u, (await preview(u)).confirmation_id)).body; };
  const tick = async (steps: number) => { for (let i = 1; i <= steps; i++) { s.clock.offsetMs += 31_000; await advanceOrders(s.ctx); } };

  it("walks through every stage in order", async () => {
    const u = await s.user();
    const o = await order(u);
    await tick(6);
    s.clock.offsetMs = 0;
    const t = (await u.get("/api/orders/latest")).body;
    expect(t).toMatchObject({ order_id: o.order_id, status: "DELIVERED", cancellable: false });
    expect(t.timeline.map((e: any) => e.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });
  it("does not skip or repeat stages when several simulators run", async () => {
    const u = await s.user();
    await order(u);
    s.clock.offsetMs = 31_000;
    await Promise.all([1, 2, 3].map(() => advanceOrders(s.ctx)));
    s.clock.offsetMs = 0;
    expect((await u.get("/api/orders/latest")).body.timeline.map((e: any) => e.status)).toEqual(["PLACED", "ACCEPTED"]);
  });
  it("can be cancelled until preparation starts", async () => {
    const u = await s.user();
    const first = await order(u);
    expect((await u.post(`/api/orders/${first.order_id}/cancel`)).body.status).toBe("CANCELLED");
    expect(code(await u.post(`/api/orders/${first.order_id}/cancel`))).toBe("ORDER_NOT_CANCELLABLE");
    const second = await order(u);
    await tick(2);
    s.clock.offsetMs = 0;
    expect(code(await u.post(`/api/orders/${second.order_id}/cancel`))).toBe("ORDER_NOT_CANCELLABLE");
    expect((await u.get(`/api/orders/${first.order_id}`)).body.status).toBe("CANCELLED");
  });
});
