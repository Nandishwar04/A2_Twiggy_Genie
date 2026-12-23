/** STUB: the screens, on real services with fixture data. A script plays the model and generated sound the microphone; see voice.ts. */
import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { advanceOrders } from "../../apps/commerce-api/src/orders";
import { chat, closeGenie, openGenie, side, tracking, type Session } from "./harness";
import { asked, box, micOff, reaches, sees, startVoice, startVoiceStack, stopVoice, wait } from "./voice";

const DOSA = "dev-d-029"; const VEG_BIRYANI = "dev-d-003"; const SALAN = "dev-d-004"; const PLATTER = "dev-d-039";
let v: Awaited<ReturnType<typeof startVoiceStack>>; let me: Session; let gate = Promise.resolve(); let letGo = () => {};
beforeAll(async () => {
  v = await startVoiceStack("browser_redesign", ({ user, lastResult: r }) => r ? { text: "Here you go." } : /no peanuts/.test(user) ? { tool: "search_restaurants", input: { query: "biryani", exclude_allergens: ["peanut"] } } : { text: `You said: ${user.split("\n").at(-1)}`, ...(/slowly/.test(user) ? { hold: gate } : {}) });
});
afterAll(async () => { letGo(); await v?.close(); });
afterEach(async () => { letGo(); const errors = me?.errors; await me?.close(); expect(errors).toEqual([]); });

const visit = async (profile: Parameters<typeof v.b.open>[0] = {}, size?: { width: number; height: number }) => { me = await v.b.open(profile); const p = await me.visit(); if (size) await p.setViewportSize(size); return p; };
const PHONE = { width: 375, height: 812 };
const heading = (p: Page, name: string | RegExp) => p.getByRole("heading", { name });
const food = (p: Page) => p.getByRole("main");
/** The menu's own title. The card that led there has the same words in a smaller heading. */
const menuOf = (p: Page, name: string) => p.getByRole("heading", { level: 1, name });
const nav = (p: Page) => p.getByRole("navigation", { name: "Main" });
const place = async (p: Page, name: string) => { await food(p).getByRole("button", { name, exact: true }).click(); await menuOf(p, name).waitFor(wait); };
const search = async (p: Page, q: string) => { await p.getByLabel("Dish, cuisine or restaurant").fill(q); await p.getByRole("button", { name: "Search" }).click(); };
const ground = (p: Page) => p.evaluate(() => { const w = globalThis as any; return w.getComputedStyle(w.document.body).backgroundColor as string; });
const LIGHT = "rgb(244, 248, 247)"; const DARK = "rgb(8, 26, 29)";
/** Answers one tool in the server's place. The others still reach it. */
const instead = (p: Page, tool: string, code: string, message: string) => p.route("**/api/tool", (r) => (r.request().postDataJSON().name === tool ? r.fulfill({ status: 409, json: { error: { code, message } } }) : r.fallback()));
const works = async (p: Page) => { await search(p, "idli"); await p.getByRole("button", { name: "Add Idli Sambar" }).waitFor(wait); };

describe("STUB: theme", () => {
  it("follows the system until a choice is made, then keeps the choice from the first byte", async () => {
    const p = await visit(); expect(await ground(p)).toBe(LIGHT);
    await p.emulateMedia({ colorScheme: "dark" }); expect(await ground(p)).toBe(DARK);
    await p.getByRole("button", { name: "Use the light theme" }).click(); await expect.poll(() => ground(p)).toBe(LIGHT);
    const html = await (await p.reload())!.text();
    expect(html).toMatch(/<html[^>]*data-theme="light"/); expect(await ground(p)).toBe(LIGHT);
    await p.getByRole("button", { name: "Use the dark theme" }).click(); await expect.poll(() => ground(p)).toBe(DARK);
    expect(await p.locator('meta[name="theme-color"]').first().getAttribute("content")).toMatch(/^#/);
  });
  it("offers all three choices in the profile, and can go back to the system", async () => {
    const p = await visit(); await p.getByRole("button", { name: /Delivering in/ }).click(); const dialog = p.getByRole("dialog", { name: "Your profile" });
    await dialog.getByText("Dark", { exact: true }).click(); await expect.poll(() => ground(p)).toBe(DARK);
    await dialog.getByText("Same as device").click(); await expect.poll(() => ground(p)).toBe(LIGHT);
  });
});

describe("STUB: finding food", () => {
  it("opens on food, with Genie closed, and counts honestly", async () => {
    const p = await visit(); await heading(p, "Top rated, ready to order").waitFor(wait);
    expect(await chat(p).count()).toBe(0);
    expect(await food(p).getByRole("button", { name: /^Add / }).count()).toBeGreaterThan(5);
    const open = p.getByRole("region", { name: "Open near you" }); const cards = await open.getByRole("article").count();
    expect(await open.innerText()).toContain(`${cards} restaurants with something for you`);
    await search(p, "dosa"); const found = p.getByRole("region", { name: "Dishes" }); await found.waitFor(wait);
    expect(await found.innerText()).toMatch(new RegExp(`Showing ${await found.getByRole("article").count()} dish(es)? from \\d+ restaurants?\\.`));
  });
  it("shows that it is loading, that nothing matched, and that a search failed", async () => {
    const p = await visit(); await heading(p, "Open near you").waitFor(wait);
    let go!: () => void; const until = new Promise<void>((ok) => { go = ok; });
    await p.route("**/api/tool", async (r) => { if (r.request().postDataJSON().name === "search_restaurants") await until; await r.fallback(); });
    await search(p, "zzqqxx"); await p.getByText("Finding food near you").waitFor({ state: "attached", ...wait }); expect(await food(p).getByRole("article").count()).toBe(0);
    go(); await heading(p, "Nothing in Hyderabad matches").waitFor(wait);
    await p.unroute("**/api/tool"); await instead(p, "search_restaurants", "INTERNAL", "Something broke on our side.");
    await p.getByRole("button", { name: "Show everything" }).click(); await food(p).getByRole("alert").getByText("Something broke on our side.").waitFor(wait);
    await p.unroute("**/api/tool"); await p.getByRole("button", { name: "Load again" }).click(); await heading(p, "Open near you").waitFor(wait);
  });
  it("opens a menu from the whole card, keeps the search for the way back, and survives a reload", async () => {
    const p = await visit(); await search(p, "dosa"); await heading(p, "Restaurants that have it").waitFor(wait);
    const card = food(p).getByRole("article").filter({ has: p.getByRole("button", { name: "Dosa Junction", exact: true }) });
    await card.scrollIntoViewIfNeeded(); const b = (await card.boundingBox())!; await p.mouse.click(b.x + 20, b.y + 20);
    await menuOf(p, "Dosa Junction").waitFor(wait); await p.reload(); await menuOf(p, "Dosa Junction").waitFor(wait);
    await p.goBack(); await heading(p, "Open near you").waitFor(wait);
    await search(p, "dosa"); await heading(p, "Restaurants that have it").waitFor(wait); await place(p, "Dosa Junction");
    await p.goBack(); await heading(p, "Restaurants that have it").waitFor(wait); expect(await p.getByLabel("Dish, cuisine or restaurant").inputValue()).toBe("dosa");
  });
  it("shows a menu with prices, diets, allergens and spice, and finds a dish in it", async () => {
    const p = await visit(); await heading(p, "Open near you").waitFor(wait); await place(p, "Dosa Junction");
    const dish = food(p).getByRole("article").filter({ has: p.getByRole("button", { name: "Add Ghee Podi Dosa" }) }); await dish.waitFor(wait);
    const text = await dish.innerText(); for (const part of ["Ghee Podi Dosa", "₹129", "Veg", "Contains", "dairy", "sesame", "Medium spicy"]) expect(text).toContain(part);
    await p.getByText("Showing 6 of 6 dishes").waitFor(wait);
    await p.getByLabel("Find on this menu").fill("coffee"); await p.getByText("Showing 1 of 6 dishes").waitFor(wait); expect(await food(p).getByRole("article").count()).toBe(1);
  });
  it("lets nobody order from a closed restaurant, and promises no time", async () => {
    const p = await visit(); await heading(p, "Closed right now").waitFor(wait);
    const card = p.getByRole("region", { name: "Closed right now" }).getByRole("article").filter({ hasText: "Shuttered Kitchen" });
    expect(await card.innerText()).not.toMatch(/about \d+ min/);
    await place(p, "Shuttered Kitchen"); await p.getByText(/is closed, so nothing can be added/).waitFor(wait);
    expect(await food(p).getByRole("article").count()).toBe(2); expect(await food(p).getByRole("button", { name: /^Add / }).count()).toBe(0);
    expect(await food(p).innerText()).not.toMatch(/about \d+ min/);
    for (const b of await food(p).getByRole("button", { name: /cannot be ordered/ }).all()) expect(await b.isDisabled()).toBe(true);
  });
  it("uses the photograph, and falls back to a drawing when it cannot be loaded or was never made", async () => {
    const own = await v.b.stack.ownDish({ name: "Mutton Biryani (Large)" }, { name: "Photo Test Kitchen" }); const none = await v.b.stack.ownDish({ name: "Something Unheard Of" });
    me = await v.b.open(); const image = (p: Page) => food(p).getByRole("article").locator("[data-food-image]").getAttribute("data-food-image");
    const at = async (id: string) => { const p = await me.tab(); await p.goto(`${v.b.url}/?restaurant=${id}`); await food(p).getByRole("article").waitFor(wait); return p; };
    expect(await image(await at(none.restaurantId))).toBe("drawing");
    const p = await at(own.restaurantId); expect(await image(p)).toBe("photo"); await expect.poll(() => food(p).getByRole("article").locator("img").evaluate((e: any) => e.naturalWidth), wait).toBeGreaterThan(0);
    await me.context.route("**/*mutton-biryani*", (r) => r.abort()); const broken = await me.context.newPage(); await broken.goto(`${v.b.url}/?restaurant=${own.restaurantId}`);
    await expect.poll(() => image(broken), wait).toBe("drawing"); await v.b.stack.prisma.dish.deleteMany({ where: { id: { in: [own.dishId, none.dishId] } } });
  });
});

describe("STUB: restrictions stay with the food", () => {
  it("hides what the profile rules out, including dishes whose allergens nobody confirmed", async () => {
    const p = await visit({ diet: "veg", allergens: ["peanut"] }); await heading(p, "Open near you").waitFor(wait); await place(p, "Red Lantern Wok");
    await food(p).getByRole("article").first().waitFor(wait); const text = await food(p).innerText();
    for (const gone of ["Chicken Hakka Noodles", "Pad Thai Tofu", "House Special Manchurian"]) expect(text).not.toContain(gone);
    expect(text).toContain("Veg Hakka Noodles"); await p.getByText("Why some dishes are left out").click(); await p.getByText(/unconfirmed allergens/).waitFor(wait);
  });
  it("carries what was asked for in the conversation into the menu, and from there into the cart", async () => {
    const p = await visit(); await openGenie(p); await box(p).fill("biryani, no peanuts"); await box(p).press("Enter"); await sees(p, "Here you go.");
    await chat(p).getByRole("button", { name: "Open the menu of Charminar Spice House" }).click(); await menuOf(p, "Charminar Spice House").waitFor(wait);
    await p.getByText(/for this order, no peanut/).waitFor(wait); expect(await food(p).getByText("Mirchi Ka Salan").count()).toBe(0);
    await food(p).getByRole("button", { name: "Add Veg Dum Biryani" }).click(); await side(p).getByText(/none lists peanut as an allergen/).waitFor(wait);
    expect(await me.db.cart()).toEqual([[VEG_BIRYANI, 1]]);
    // The server remembers as well, whichever way the next dish comes.
    expect((await me.user.add(SALAN)).body.error.code).toBe("DISH_NOT_ALLOWED");
  });
});

describe("STUB: cart, confirmation and tracking", () => {
  it.each([["wide", undefined], ["phone", PHONE]] as const)("says why a dish could not be added and stays usable: %s", async (name, size) => {
    const p = await visit({}, size); await search(p, "masala dosa"); await instead(p, "add_to_cart", "RESTAURANT_CLOSED", "This restaurant is not accepting orders right now.");
    await p.getByRole("button", { name: "Add Masala Dosa" }).click();
    if (name === "wide") { await side(p).getByRole("alert").getByText(/not accepting orders/).waitFor(wait); expect(await p.locator("dialog").count()).toBe(0); }
    else { const d = p.getByRole("dialog", { name: "Your cart" }); await d.getByRole("alert").getByText(/not accepting orders/).waitFor(wait); await d.getByRole("button", { name: "Close" }).click(); }
    expect(await p.getByRole("button", { name: "Add Masala Dosa" }).isEnabled()).toBe(true); await works(p);
  });
  it("frees the page when a dialog's window grows until the cart fits beside the food", async () => {
    const p = await visit({}, PHONE); await nav(p).getByRole("button", { name: /^Cart/ }).click(); await p.getByRole("dialog").waitFor(wait);
    await p.setViewportSize({ width: 1280, height: 900 }); await expect.poll(() => p.locator("dialog").count(), wait).toBe(0); await works(p);
  });
  it("changes amounts from the food itself, shows the server's totals and empties the cart", async () => {
    const p = await visit(); await search(p, "masala dosa"); await food(p).getByRole("button", { name: "Add Masala Dosa" }).click();
    const amount = food(p).getByRole("group", { name: "Quantity of Masala Dosa" }).first(); await amount.getByRole("button", { name: "One more" }).click();
    await expect.poll(() => side(p).innerText(), wait).toContain("₹218"); expect(await me.db.cart()).toEqual([[DOSA, 2]]);
    await side(p).getByRole("button", { name: "Clear cart" }).click(); await side(p).getByRole("button", { name: "Empty it" }).click();
    await side(p).getByText("Nothing here yet").waitFor(wait); expect(await me.db.cart()).toEqual([]); await food(p).getByRole("button", { name: "Add Masala Dosa" }).waitFor(wait);
  });
  it("checks out on a phone, with every approval, and follows the order to the door", async () => {
    const p = await visit({ budget: 1000 }, PHONE); await me.user.add(PLATTER, 2); await p.reload();
    await p.getByRole("button", { name: "Cart, 2 items, ₹2,598" }).click(); const sheet = p.getByRole("dialog");
    await sheet.getByRole("button", { name: "Review order" }).click(); const card = sheet.getByRole("region", { name: "Order preview" }); await card.waitFor(wait);
    for (const part of ["The Nizam Table", "2 × Royal Veg Platter", "₹1,299 each", "₹2,598", "Hyderabad"]) expect(await card.innerText()).toContain(part);
    const confirm = card.getByRole("button", { name: /^Confirm order/ }); const boxes = card.getByRole("checkbox"); expect([await boxes.count(), await confirm.isDisabled()]).toEqual([2, true]);
    await boxes.nth(0).check(); expect(await confirm.isDisabled()).toBe(true);
    // Closing the sheet and coming back asks again: a tick is for what is on the screen.
    await sheet.getByRole("button", { name: "Close" }).click(); expect(await me.db.orders()).toEqual([]); await p.getByRole("button", { name: "Review order, ₹2,598" }).click();
    expect([await boxes.nth(0).isChecked(), await boxes.nth(1).isChecked()]).toEqual([false, false]);
    for (const x of await boxes.all()) await x.check(); await confirm.click();
    const order = food(p).getByRole("region", { name: "Order tracking" }); await order.getByText("Order in progress").waitFor(wait); expect(await p.locator("dialog").count()).toBe(0);
    const [o] = await me.db.orders(); expect(o!.totalPaise).toBe(259800);
    for (const [label, title] of [["Accepted by the restaurant", "Order in progress"], ["Being prepared", "Order in progress"], ["Out for delivery", "On its way"], ["Delivered", "Delivered. Enjoy!"]] as const) {
      await v.b.stack.prisma.order.update({ where: { id: o!.id }, data: { nextTransitionAt: new Date(0) } }); await advanceOrders(v.b.stack.ctx);
      // Two of the steps are read after a reload, the others arrive by themselves.
      if (/Being prepared|Out for/.test(label)) await p.reload();
      await expect.poll(() => order.locator('[aria-current="step"]').innerText(), wait).toContain(label); await order.getByRole("heading", { name: title }).waitFor(wait);
    }
    expect(await order.getByRole("button", { name: "Cancel order" }).count()).toBe(0);
    await order.getByRole("button", { name: "Start a new order" }).click(); await heading(p, "Open near you").waitFor(wait);
  });
  it("opens the full order from beside the food", async () => {
    const p = await visit(); await me.user.add(DOSA); await p.reload(); await side(p).getByRole("button", { name: "Review order" }).click(); await side(p).getByRole("button", { name: /^Confirm order/ }).click();
    await tracking(p).getByRole("button", { name: "View full order" }).click(); await food(p).getByRole("heading", { name: "What you ordered" }).waitFor(wait);
    expect(await food(p).innerText()).toMatch(/Estimated around/); await side(p).getByText("Nothing here yet").waitFor(wait);
  });
});

describe("STUB: Genie beside the food", () => {
  it("opens and closes with the keyboard, returns the focus, and loses neither the conversation nor a reply under way", async () => {
    const p = await visit(); gate = new Promise((ok) => { letGo = ok; }); const opener = p.getByRole("button", { name: "Ask Genie", exact: true });
    await opener.focus(); await p.keyboard.press("Enter"); await box(p).waitFor(wait); expect(await box(p).evaluate((e: any) => e === e.ownerDocument.activeElement)).toBe(true);
    await box(p).fill("slowly"); await p.keyboard.press("Enter"); await sees(p, "You"); await p.keyboard.press("Escape"); await expect.poll(() => chat(p).count()).toBe(0);
    await expect.poll(() => opener.evaluate((e: any) => e === e.ownerDocument.activeElement)).toBe(true); letGo();
    await place(p, "Dosa Junction"); await openGenie(p); await sees(p, "You said: slowly"); expect((await me.db.turns()).map((t) => t.status)).toEqual(["COMPLETED"]);
  });
  it("starts and stops the microphone, and turns it off when Genie is closed", async () => {
    const s = await v.visit(); me = s.me; const { p } = s; await startVoice(p).click(); await reaches(p, "LISTENING"); expect(await micOff(p)).toBe(false); await stopVoice(p).click(); await reaches(p, null); expect(await micOff(p)).toBe(true);
    await startVoice(p).click(); await reaches(p, "LISTENING"); await closeGenie(p); await expect.poll(() => micOff(p), wait).toBe(true);
    await v.talk(p); await p.waitForTimeout(500); await openGenie(p); expect([await asked(p), (await me.db.turns()).length, await stopVoice(p).count()]).toEqual([2, 0, 0]);
  });
  it("turns the microphone off when a menu is opened from the conversation on a phone, where Genie covers everything", async () => {
    const s = await v.visit(); me = s.me; const { p } = s; await p.setViewportSize(PHONE); await box(p).fill("biryani, no peanuts"); await box(p).press("Enter"); await sees(p, "Here you go.");
    await startVoice(p).click(); await reaches(p, "LISTENING"); await chat(p).getByRole("button", { name: "Open the menu of Charminar Spice House" }).click();
    await menuOf(p, "Charminar Spice House").waitFor(wait); await expect.poll(() => micOff(p), wait).toBe(true); expect(await chat(p).count()).toBe(0);
  });
  it("keeps listening while a menu opens beside it on a wide screen", async () => {
    const s = await v.visit(); me = s.me; const { p } = s; await startVoice(p).click(); await reaches(p, "LISTENING"); await place(p, "Dosa Junction"); await v.ask(p, "Cart dikhao."); await sees(p, "You said: Cart dikhao."); expect(await micOff(p)).toBe(false);
  });
});

describe("STUB: every size", () => {
  it("moves between the screens with the phone's navigation", async () => {
    const p = await visit({}, PHONE); await heading(p, "Open near you").waitFor(wait); const at = () => nav(p).locator('[aria-current="page"]').innerText();
    expect(await at()).toContain("Discover");
    await nav(p).getByRole("button", { name: "Genie" }).click(); await box(p).waitFor(wait); const g = (await p.getByRole("region", { name: "Genie" }).boundingBox())!; expect([g.x, g.width, Math.round(g.height)]).toEqual([0, 375, 812]);
    await closeGenie(p); await nav(p).getByRole("button", { name: /^Cart/ }).click(); await p.getByRole("dialog").getByText("Nothing here yet").waitFor(wait); await p.keyboard.press("Escape"); await p.getByRole("dialog").waitFor({ state: "hidden", ...wait });
    await nav(p).getByRole("button", { name: "Profile" }).click(); await p.getByRole("dialog", { name: "Your profile" }).waitFor(wait); await p.keyboard.press("Escape");
    await expect.poll(() => nav(p).getByRole("button", { name: "Profile" }).evaluate((e: any) => e === e.ownerDocument.activeElement)).toBe(true);
  });
  it.each([320, 375, 768, 1024, 1280, 1440])("never scrolls sideways at %i pixels", async (width) => {
    const p = await visit({ diet: "veg", allergens: ["peanut"] }, { width, height: 800 }); const extra = () => p.evaluate(() => { const w = globalThis as any; return w.document.documentElement.scrollWidth - w.innerWidth; });
    await heading(p, "Open near you").waitFor(wait); expect(await extra()).toBe(0); await place(p, "Dosa Junction"); expect(await extra()).toBe(0);
    if (width < 768) await nav(p).getByRole("button", { name: "Genie" }).click(); else await openGenie(p); await box(p).waitFor(wait); expect(await extra()).toBe(0);
    expect(await p.getByRole("button", { name: "Close Genie" }).isVisible()).toBe(true);
  });
});
