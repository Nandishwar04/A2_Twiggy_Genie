/** Everything here works by buttons. Genie has no key at all, so no model, real or fake, takes part. */
import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { advanceOrders } from "../../apps/commerce-api/src/orders";
import { card, side, startBrowserStack, tracking, type BrowserStack, type Session } from "./harness";

const DOSA = "dev-d-029"; const VADA = "dev-d-032"; const PLATTER = "dev-d-039"; const SALAN = "dev-d-004";
let b: BrowserStack; let me: Session;
beforeAll(async () => { b = await startBrowserStack("browser_buttons"); });
afterAll(() => b?.close());
afterEach(async () => { const errors = me?.errors; await me?.close(); expect(errors).toEqual([]); });

const wait = { timeout: 10_000 };
const review = async (p: Page) => { await side(p).getByRole("button", { name: "Review order" }).click(); await card(p).waitFor(wait); };
const confirm = (p: Page) => card(p).getByRole("button", { name: /^Confirm order/ });
const search = async (p: Page, q: string) => { await p.getByLabel("Dish, cuisine or restaurant").fill(q); await p.getByRole("button", { name: "Search" }).click(); };

describe("NO MODEL: duplicate orders", () => {
  it("places one order for a double click", async () => {
    me = await b.open(); await me.user.add(DOSA); const p = await me.visit(); await review(p);
    await confirm(p).dblclick();
    await tracking(p).getByText("Order in progress").waitFor(wait);
    expect(await me.db.orders()).toHaveLength(1);
    expect(await me.db.cart()).toEqual([]);
  });
  it("places one order for simultaneous requests, and refuses the others", async () => {
    me = await b.open(); await me.user.add(DOSA); const p = await me.visit(); await review(p);
    const [c] = await me.db.confirmations();
    const codes = await p.evaluate((id) => Promise.all(Array.from({ length: 5 }, () => fetch("/api/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmation_id: id }) }).then((r) => r.json() as Promise<any>).then((r) => r.error?.code ?? "PLACED"))), c!.id);
    expect(codes.sort()).toEqual(["CONFIRMATION_CONSUMED", "CONFIRMATION_CONSUMED", "CONFIRMATION_CONSUMED", "CONFIRMATION_CONSUMED", "PLACED"]);
    expect(await me.db.orders()).toHaveLength(1);
  });
  it("shows the order, not an error, when the answer to the first click was lost", async () => {
    me = await b.open(); await me.user.add(DOSA); const p = await me.visit(); await review(p);
    await p.route("**/api/confirm", async (r) => { await r.fetch(); await r.abort(); }, { times: 1 });
    await confirm(p).click();
    await card(p).getByRole("alert").waitFor(wait);
    expect(await me.db.orders()).toHaveLength(1);
    await confirm(p).click();
    await tracking(p).getByText("Order in progress").waitFor(wait);
    expect(await me.db.orders()).toHaveLength(1);
  });
});

describe("NO MODEL: orders above ₹2,000", () => {
  it("needs every box ticked before it can be confirmed", async () => {
    me = await b.open({ budget: 1000 }); await me.user.add(PLATTER, 2); const p = await me.visit(); await review(p);
    const boxes = card(p).getByRole("checkbox");
    expect(await boxes.count()).toBe(2);
    expect(await confirm(p).isDisabled()).toBe(true);
    await boxes.nth(0).check();
    expect(await confirm(p).isDisabled()).toBe(true);
    // The server insists as well, whatever the page allows.
    const [c] = await me.db.confirmations();
    const direct = await p.evaluate((id) => fetch("/api/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmation_id: id, acknowledge: ["OVER_BUDGET"], total: 2598 }) }).then((r) => r.json() as Promise<any>), c!.id);
    expect(direct.error.code).toBe("APPROVAL_REQUIRED");
    expect(await me.db.orders()).toEqual([]);
    await boxes.nth(1).check();
    await confirm(p).click();
    await tracking(p).getByText("Order in progress").waitFor(wait);
    const [after] = await me.db.confirmations();
    expect([...after!.approvals].sort()).toEqual(["HIGH_VALUE", "OVER_BUDGET"]);
    expect((await me.db.orders()).map((o) => o.totalPaise)).toEqual([after!.totalPaise]);
  });
  it("asks for no extra approval below that", async () => {
    me = await b.open(); await me.user.add(DOSA); const p = await me.visit(); await review(p);
    expect(await card(p).getByRole("checkbox").count()).toBe(0);
    expect(await confirm(p).isEnabled()).toBe(true);
  });
});

describe("NO MODEL: previews", () => {
  it("refuses a preview after the cart changed in another tab, and shows the new cart", async () => {
    me = await b.open(); await me.user.add(DOSA); const p = await me.visit(); await review(p);
    const other = await me.visit();
    await side(other).getByRole("button", { name: "One more" }).click();
    await expect.poll(me.db.cart).toEqual([[DOSA, 2]]);
    await confirm(p).click();
    await side(p).getByRole("alert").getByText(/cart changed after this preview/).waitFor(wait);
    await expect.poll(() => side(p).getByRole("group", { name: /Masala Dosa/ }).innerText()).toContain("2");
    expect(await card(p).count()).toBe(0);
    expect(await me.db.orders()).toEqual([]);
    await review(p); await confirm(p).click();
    await tracking(p).getByText("Order in progress").waitFor(wait);
    expect((await me.db.orders()).map((o) => o.totalPaise)).toEqual([21800]);
  });
  it("orders exactly what was shown when approved", async () => {
    me = await b.open(); await me.user.add(DOSA, 2); await me.user.add(VADA); const p = await me.visit(); await review(p);
    const text = await card(p).innerText();
    for (const part of ["Dosa Junction", "2 × Masala Dosa", "₹109 each", "1 × Medu Vada", "₹307", "Hyderabad", "min"]) expect(text).toContain(part);
    await confirm(p).click();
    await tracking(p).getByText("2 × Masala Dosa").waitFor(wait);
    const [o] = await me.db.orders(); const [c] = await me.db.confirmations();
    expect(o).toMatchObject({ totalPaise: 30700, status: "PLACED", confirmationId: c!.id });
    expect(c!.consumedAt).not.toBeNull();
  });
  it("orders nothing when rejected, and keeps the cart", async () => {
    me = await b.open(); await me.user.add(DOSA); const p = await me.visit(); await review(p);
    await card(p).getByRole("button", { name: "Change the cart" }).click();
    await side(p).getByRole("heading", { name: "Your cart" }).waitFor(wait);
    expect(await card(p).count()).toBe(0);
    expect(await me.db.orders()).toEqual([]);
    expect(await me.db.cart()).toEqual([[DOSA, 1]]);
    expect((await me.db.confirmations())[0]!.consumedAt).toBeNull();
  });
});

describe("NO MODEL: the cart", () => {
  it("adds from search, changes quantity and removes", async () => {
    me = await b.open(); const p = await me.visit();
    await search(p, "masala dosa");
    await p.getByRole("button", { name: "Add Masala Dosa" }).click();
    const row = side(p).getByRole("group", { name: "Quantity of Masala Dosa" });
    await row.waitFor(wait);
    expect(await me.db.cart()).toEqual([[DOSA, 1]]);
    const versions = [await me.db.cartVersion()];
    const step = async (press: string, shown: string, rows: unknown[]) => {
      await row.getByRole("button", { name: press }).click();
      await expect.poll(() => row.innerText()).toContain(shown);
      expect(await me.db.cart()).toEqual(rows);
      versions.push(await me.db.cartVersion());
    };
    await step("One more", "2", [[DOSA, 2]]);
    expect(await side(p).innerText()).toContain("₹218");
    await step("One fewer", "1", [[DOSA, 1]]);
    await side(p).getByRole("button", { name: "Remove Masala Dosa" }).click();
    await side(p).getByText("Nothing here yet").waitFor(wait);
    expect(await me.db.cart()).toEqual([]);
    versions.push(await me.db.cartVersion());
    expect(versions).toEqual([...new Set(versions)].sort((x, y) => x - y));
  });
  it("asks before switching restaurant, and does as it is told", async () => {
    me = await b.open(); await me.user.add(DOSA); const p = await me.visit();
    await search(p, "mirchi ka salan");
    const add = p.getByRole("button", { name: "Add Mirchi Ka Salan" }); const dialog = p.getByRole("dialog", { name: "Start a new cart?" });
    await add.click(); await dialog.waitFor(wait);
    expect(await dialog.innerText()).toContain("Dosa Junction");
    await dialog.getByRole("button", { name: "Keep my cart" }).click();
    await dialog.waitFor({ state: "hidden", ...wait });
    expect(await me.db.cart()).toEqual([[DOSA, 1]]);
    expect(await side(p).innerText()).toContain("Dosa Junction");
    await add.click(); await dialog.getByRole("button", { name: "Start new cart" }).click();
    await side(p).getByText("Charminar Spice House").waitFor(wait);
    expect(await side(p).innerText()).not.toContain("Masala Dosa");
    expect(await me.db.cart()).toEqual([[SALAN, 1]]);
  });
  it("says what the menu lists about an allergy, and never promises that a dish is free of it", async () => {
    me = await b.open({ allergens: ["sesame"] }); await me.user.add(DOSA); const p = await me.visit();
    await side(p).getByText(/none lists sesame as an allergen/).waitFor(wait);
    expect(await side(p).innerText()).not.toMatch(/free of/i);
  });
  it("comes back after a reload", async () => {
    me = await b.open(); await me.user.add(DOSA, 3); const p = await me.visit(); await review(p);
    await p.reload();
    await side(p).getByRole("group", { name: "Quantity of Masala Dosa" }).waitFor(wait);
    expect(await side(p).innerText()).toContain("₹327");
    expect(await me.db.cart()).toEqual([[DOSA, 3]]);
    expect(await me.db.orders()).toEqual([]);
  });
});

describe("NO MODEL: after the order", () => {
  /** Moves the order on with the real simulator step, without waiting for its timer. */
  const advance = async (id: string) => { await b.stack.prisma.order.update({ where: { id }, data: { nextTransitionAt: new Date(0) } }); await advanceOrders(b.stack.ctx); };
  const order = async () => {
    me = await b.open(); await me.user.add(DOSA); const p = await me.visit(); await review(p); await confirm(p).click();
    await tracking(p).getByText("Order in progress").waitFor(wait);
    return { p, id: (await me.db.orders())[0]!.id };
  };
  const step = (p: Page) => tracking(p).locator('[aria-current="step"]');
  it("follows the order, survives a reload and cancels in time", async () => {
    const { p, id } = await order();
    await advance(id);
    await expect.poll(() => step(p).innerText(), wait).toContain("Accepted by the restaurant");
    await p.reload();
    await expect.poll(() => step(p).innerText(), wait).toContain("Accepted by the restaurant");
    await tracking(p).getByRole("button", { name: "Cancel order" }).click();
    await tracking(p).getByRole("button", { name: "Keep it" }).click();
    expect((await me.db.orders())[0]!.status).toBe("ACCEPTED");
    await tracking(p).getByRole("button", { name: "Cancel order" }).click();
    await tracking(p).getByRole("button", { name: "Cancel order" }).click();
    await tracking(p).getByRole("heading", { name: "Order cancelled" }).waitFor(wait);
    const [o] = await me.db.orders();
    expect([o!.status, o!.events.map((e) => e.status)]).toEqual(["CANCELLED", ["PLACED", "ACCEPTED", "CANCELLED"]]);
  });
  it("refuses to cancel once cooking has started", async () => {
    const { p, id } = await order();
    // Open the question first, so that the page still offers what the server no longer allows.
    await tracking(p).getByRole("button", { name: "Cancel order" }).click();
    await p.route("**/api/tool", (r) => (r.request().postData()?.includes("track_order") ? r.abort() : r.continue()));
    await advance(id); await advance(id);
    await tracking(p).getByRole("button", { name: "Cancel order" }).click();
    await tracking(p).getByText(/can no longer be cancelled/).waitFor(wait);
    expect((await me.db.orders())[0]!.status).toBe("PREPARING");
  });
});
