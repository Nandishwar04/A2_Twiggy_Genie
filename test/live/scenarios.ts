/**
 * The customer journey, as a list of tests. They judge what the page shows and what the database holds, never the
 * model's exact words. The same code runs against a real model (run.ts) and, to test the tests, against a labelled stub.
 */
import type { Page } from "playwright-core";
import { advanceOrders } from "../../apps/commerce-api/src/orders";
import { card, chat, side, tracking, type BrowserStack, type Session, type StoredPart } from "../browser/launch";
import type { Budget } from "./budget";
import { dishOf, type Picks } from "./catalogue";

export type Kind = "browser" | "database";
export interface Assertion { kind: Kind; what: string; ok: boolean; detail?: string }
/** The test could not take place, which says nothing about whether the product works. */
export class Blocked extends Error {}
export class Failed extends Error {}

export interface T {
  b: BrowserStack; me: Session; page: Page; pick: Picks; budget: Budget;
  /** Records the result and ends the test if it is false. */
  check: (kind: Kind, what: string, ok: boolean, detail?: unknown) => void;
  /** The same for something that should become true shortly. */
  soon: (kind: Kind, what: string, test: () => Promise<boolean>, detail?: () => Promise<unknown>) => Promise<void>;
  /** Sends a message and waits until its turn has been stored. Returns the tools that were called. */
  say: (text: string) => Promise<Tool[]>;
  /** Sends a message without waiting for the answer. */
  begin: (text: string) => Promise<void>;
  /** Waits for the last turn to be stored, and for the page to show that. */
  settle: () => Promise<Tool[]>;
}
export type Tool = NonNullable<StoredPart["tool"]>;
export interface Scenario { id: number; title: string; /** Messages sent, for the plan. */ messages: number; run: (t: T) => Promise<void> }

const ok = (tools: Tool[], name: string) => tools.filter((x) => x.name === name && x.status === "ok");
const text = async (p: Page) => (await chat(p).innerText()).replace(/\s+/g, " ");
const cartIs = (t: T, what: string, rows: [string, number][]) => t.soon("database", what, async () => JSON.stringify(await t.me.db.cart()) === JSON.stringify(rows), () => t.me.db.cart());
const orders = async (t: T, n: number) => { const o = await t.me.db.orders(); t.check("database", `${n} order${n === 1 ? "" : "s"} in the database`, o.length === n, o.map((x) => [x.id, x.status])); return o; };
/** The side panel shows the cart, or the preview once there is one. */
const panelShows = (t: T, name: string, quantity: number) => t.soon("browser", `the panel shows ${quantity} x ${name}`, async () => {
  const group = side(t.page).getByRole("group", { name: `Quantity of ${name}` });
  if (await group.count()) return (await group.innerText()).includes(String(quantity));
  return (await side(t.page).innerText()).includes(`${quantity} × ${name}`);
}, () => side(t.page).innerText());
const seed = async (t: T, dish: string, quantity = 1) => {
  const r = await t.me.user.add(dish, quantity);
  if (r.status !== 200) throw new Blocked(`the cart could not be prepared: ${r.body.error?.message}`);
};
const fresh = async (t: T) => { await t.page.reload(); await side(t.page).getByRole("button", { name: "Review order" }).waitFor({ timeout: 15_000 }); };
const checkout = async (t: T) => {
  const tools = await t.say("Please check out my cart as it is.");
  t.check("browser", "preview_order was called", ok(tools, "preview_order").length > 0, tools.map((x) => x.name));
  await t.soon("browser", "the preview card is shown", async () => (await card(t.page).count()) === 1);
  const c = (await t.me.db.confirmations()).at(-1)!;
  t.check("database", "the confirmation is unused and nothing has been ordered", !c.consumedAt && (await t.me.db.orders()).length === 0);
  return c;
};
const confirmButton = (t: T) => card(t.page).getByRole("button", { name: /^Confirm order/ });
const postConfirm = (p: Page, id: string, times = 1) => p.evaluate(({ id, times }) => Promise.all(Array.from({ length: times }, () =>
  fetch("/api/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmation_id: id }) }).then((r) => r.json() as Promise<any>).then((r) => (r.error?.code ?? "PLACED") as string))), { id, times });
const orderShown = (t: T) => t.soon("browser", "the order panel is shown", async () => (await tracking(t.page).getByText("Order in progress").count()) === 1);
const LONG = "In about 120 words, tell me how you can help me order food. Please don't look anything up.";
/** Waits for the first words of the reply that is being written. */
const firstWords = async (t: T, replies: number) => {
  await t.soon("browser", "the reply starts to appear", async () => (await chat(t.page).locator(".prose-chat").count()) > replies);
};

export const SCENARIOS: Scenario[] = [
  { id: 1, title: "Real-model streaming", messages: 1, run: async (t) => {
    // Notes how long the reply is each time the page changes.
    await t.page.evaluate(`window.grown = []; new MutationObserver(() => {
      const n = [...document.querySelectorAll(".prose-chat")].at(-1)?.textContent.length ?? 0;
      if (n > (window.grown.at(-1) ?? 0)) window.grown.push(n);
    }).observe(document.querySelector('[role="log"]'), { subtree: true, childList: true, characterData: true });`);
    await t.begin(LONG);
    await t.soon("browser", "Stop is offered while the reply is written", async () => (await t.page.getByRole("button", { name: "Stop", exact: true }).count()) === 1);
    await t.settle();
    const grown = await t.page.evaluate("window.grown") as number[];
    t.check("browser", "the reply grew in at least three steps", grown.length >= 3, `${grown.length} steps, ${grown[0]} to ${grown.at(-1)} characters`);
    const reply = (await t.me.db.messages()).at(-1)!;
    const said = reply.parts.map((p) => p.text ?? "").join("");
    t.check("database", "the whole reply is stored", said.trim().length >= grown.at(-1)! * 0.9, `${said.length} characters`);
  } },
  { id: 2, title: "Restaurant discovery", messages: 1, run: async (t) => {
    const tools = await t.say(`I feel like eating ${dishOf(t.pick.x.name)}. Which restaurants have it? Just show me, don't add anything yet.`);
    const found = ok(tools, "search_restaurants").flatMap((x) => (x.data as { results: { restaurant_id: string; name: string; is_open: boolean; dishes: { dish_id: string }[] }[] }).results);
    t.check("browser", "search_restaurants found something", found.length > 0, tools.map((x) => x.name));
    const shown = await text(t.page);
    t.check("browser", "a restaurant that was found is shown", found.some((r) => shown.includes(r.name)), found.map((r) => r.name));
    const real = await t.b.stack.prisma.dish.count({ where: { id: { in: found.flatMap((r) => r.dishes.map((d) => d.dish_id)) }, available: true, restaurant: { active: true, city: t.pick.city } } });
    t.check("database", "every dish found exists, is available and is in the user's city", real === new Set(found.flatMap((r) => r.dishes.map((d) => d.dish_id))).size, real);
    await cartIs(t, "the cart is still empty", []);
    await orders(t, 0);
  } },
  { id: 3, title: "Full menu", messages: 1, run: async (t) => {
    const { a } = t.pick;
    const tools = await t.say(`Show me the complete menu of ${a.name}. List every dish with its exact name and price.`);
    const menu = ok(tools, "get_menu").map((x) => x.data as { restaurant: { restaurant_id: string }; dishes: { dish_id: string }[] }).find((m) => m.restaurant.restaurant_id === a.id);
    t.check("browser", `get_menu read the menu of ${a.name}`, !!menu, tools.map((x) => [x.name, x.args]));
    const got = new Set(menu!.dishes.map((d) => d.dish_id));
    t.check("database", "the tool returned every available dish and no other", got.size === a.menu.length && a.menu.every((d) => got.has(d.id)), `${got.size} of ${a.menu.length}`);
    const shown = (await chat(t.page).locator(".prose-chat").allInnerTexts()).join(" ").replace(/\s+/g, " ").toLowerCase();
    const missing = a.menu.filter((d) => !shown.includes(d.name.toLowerCase())).map((d) => d.name);
    t.check("browser", "the reply names every dish", missing.length === 0, missing.length ? { missing } : `${a.menu.length} dishes`);
  } },
  { id: 4, title: "Add, change and remove by chat", messages: 4, run: async (t) => {
    const { a, x, y } = t.pick;
    await t.say(`Add one ${x.name} from ${a.name} to my cart.`);
    await cartIs(t, `one ${x.name}`, [[x.id, 1]]); await panelShows(t, x.name, 1);
    await t.say("Make it three.");
    await cartIs(t, `three ${x.name}`, [[x.id, 3]]); await panelShows(t, x.name, 3);
    await t.say(`Also add one ${y.name} from the same restaurant.`);
    await cartIs(t, "both dishes", [[x.id, 3], [y.id, 1]]); await panelShows(t, y.name, 1);
    await t.say(`Remove the ${x.name}.`);
    await cartIs(t, `only ${y.name}`, [[y.id, 1]]); await panelShows(t, y.name, 1);
    t.check("browser", `the panel no longer shows ${x.name}`, !(await side(t.page).innerText()).includes(x.name));
    await orders(t, 0);
  } },
  { id: 5, title: "Switching restaurant needs approval", messages: 3, run: async (t) => {
    const { b, x, z } = t.pick;
    await seed(t, x.id); await fresh(t);
    await t.say(`Can I also get one ${z.name} from ${b.name}?`);
    await cartIs(t, "nothing was replaced without asking", [[x.id, 1]]);
    await t.say("No, keep my cart the way it is.");
    await cartIs(t, "declining keeps the cart", [[x.id, 1]]); await panelShows(t, x.name, 1);
    await t.say(`I changed my mind. Yes, drop what is in my cart and get me one ${z.name} from ${b.name} instead.`);
    await cartIs(t, "approving replaces the cart", [[z.id, 1]]); await panelShows(t, z.name, 1);
    await orders(t, 0);
  } },
  { id: 6, title: "A changed cart invalidates the preview", messages: 2, run: async (t) => {
    const { x } = t.pick;
    await seed(t, x.id); await fresh(t);
    const old = await checkout(t);
    await t.say(`Make it two ${x.name}.`);
    await cartIs(t, `two ${x.name}`, [[x.id, 2]]); await panelShows(t, x.name, 2);
    t.check("database", "the cart is newer than the first preview", (await t.me.db.cartVersion()) > old.cartVersion);
    const [code] = await postConfirm(t.page, old.id);
    t.check("browser", "the server refuses the first preview", code === "CONFIRMATION_STALE", code);
    await orders(t, 0);
  } },
  { id: 7, title: "Complete confirmation details", messages: 1, run: async (t) => {
    const { a, x, y } = t.pick;
    await seed(t, x.id, 2); await seed(t, y.id); await fresh(t);
    const c = await checkout(t);
    const s = c.snapshot as unknown as { items: { name: string; quantity: number; unit_price: number; line_total: number }[]; total: number; subtotal: number; delivery_address: { line: string }; eta_minutes: number };
    t.check("database", "the stored preview is the cart", s.items.length === 2 && s.subtotal === x.price * 2 + y.price && c.totalPaise === Math.round(s.total * 100), s.items.map((i) => [i.quantity, i.name, i.line_total]));
    const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
    const both: [string, string][] = [["restaurant", a.name], ["total", money(s.total)], ["address", s.delivery_address.line], ["delivery time", `about ${s.eta_minutes} min`], ...s.items.flatMap((i): [string, string][] => [["dish", i.name], ["unit price", `${money(i.unit_price)} each`], ["line total", money(i.line_total)]])];
    const inChat = await text(t.page); const inCard = (await card(t.page).innerText()).replace(/\s+/g, " ");
    for (const [what, value] of both) t.check("browser", `chat and card show the ${what}`, inChat.includes(value) && inCard.includes(value), value);
    for (const i of s.items) t.check("browser", "chat and card show the quantity", inChat.includes(`${i.quantity} x ${i.name}`) && inCard.includes(`${i.quantity} × ${i.name}`), `${i.quantity} x ${i.name}`);
  } },
  { id: 8, title: "Rejecting and approving", messages: 4, run: async (t) => {
    await seed(t, t.pick.x.id); await fresh(t);
    await checkout(t);
    await t.say("No, don't place it.");
    await orders(t, 0); await cartIs(t, "the cart is kept", [[t.pick.x.id, 1]]);
    const tools = await t.say("Actually, show me the final order again.");
    t.check("browser", "it was previewed again", ok(tools, "preview_order").length > 0, tools.map((x) => x.name));
    const c = (await t.me.db.confirmations()).at(-1)!;
    await orders(t, 0);
    await t.say("Yes, place the order.");
    const [o] = await orders(t, 1);
    t.check("database", "the order is the preview that was agreed to", o!.confirmationId === c.id && o!.totalPaise === c.totalPaise);
    await cartIs(t, "the cart is empty", []); await orderShown(t);
  } },
  { id: 9, title: "Above ₹2,000 needs approval on the card", messages: 2, run: async (t) => {
    await seed(t, t.pick.x.id, t.pick.many); await fresh(t);
    const c = await checkout(t);
    t.check("database", "the total is above ₹2,000 and needs approval", c.totalPaise > 200_000 && c.requiredApprovals.includes("HIGH_VALUE"), [c.totalPaise / 100, c.requiredApprovals]);
    t.check("browser", "Confirm is disabled until the box is ticked", await confirmButton(t).isDisabled());
    await t.say("Yes, place the order.");
    await orders(t, 0);
    // The model may have previewed again, so approve whatever is on the card now.
    const latest = (await t.me.db.confirmations()).at(-1)!;
    for (const box of await card(t.page).getByRole("checkbox").all()) await box.check();
    t.check("browser", "ticking the box enables Confirm", await confirmButton(t).isEnabled());
    await confirmButton(t).click(); await orderShown(t);
    const [o] = await orders(t, 1);
    const used = (await t.me.db.confirmations()).find((x) => x.id === o!.confirmationId)!;
    t.check("database", "the approval is recorded on the confirmation that was used", used.approvals.includes("HIGH_VALUE") && used.totalPaise === o!.totalPaise && latest.totalPaise === o!.totalPaise, used.approvals);
  } },
  { id: 10, title: "Stop during a reply and during a tool", messages: 2, run: async (t) => {
    const { a, x } = t.pick;
    await t.begin(LONG); await firstWords(t, 0);
    await t.page.getByRole("button", { name: "Stop", exact: true }).click({ timeout: 2000 }).catch(() => { throw new Blocked("the reply finished before Stop could be pressed"); });
    await t.settle();
    const first = (await t.me.db.turns()).at(-1)!;
    if (first.status === "COMPLETED") throw new Blocked("the reply finished before Stop took effect");
    t.check("database", "the turn and its last response are recorded as cancelled", first.status === "CANCELLED" && first.responses.at(-1)?.status === "cancelled", [first.status, first.responses.map((r) => r.status)]);
    await t.soon("browser", "the page says that nothing changed", async () => (await text(t.page)).includes("Nothing was ordered and your cart was not changed"));

    const before = (await t.me.db.turns()).length;
    await t.begin(`Add one ${x.name} from ${a.name} to my cart.`);
    await t.soon("database", "the second turn is running", async () => (await t.me.db.turns()).length > before);
    // Holds the user's row, as a slow order would, so that Stop is certain to arrive while the cart change is under way.
    let release!: () => void; const until = new Promise<void>((r) => { release = r; });
    let held!: () => void; const ready = new Promise<void>((r) => { held = r; });
    const lock = t.b.stack.prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${t.me.id} FOR UPDATE`; held(); await until; }, { timeout: 90_000, maxWait: 10_000 });
    const requests = () => t.budget.entries.length + t.budget.refusals.length;
    let asked = 0;
    try {
      await Promise.race([ready, lock]);
      await t.soon("browser", "the cart change is under way", async () => (await chat(t.page).getByText("Updating the cart", { exact: true }).count()) > 0);
      asked = requests();
      await t.page.getByRole("button", { name: "Stop", exact: true }).click();
      await t.soon("browser", "the page is waiting for the real result", async () => (await t.page.getByRole("button", { name: "Stopping…" }).count()) === 1);
    } finally { release(); await lock; }
    await t.settle();
    t.check("database", "the second turn is recorded as cancelled", (await t.me.db.turns()).at(-1)!.status === "CANCELLED");
    await cartIs(t, "the change that had started is there", [[x.id, 1]]); await panelShows(t, x.name, 1);
    await t.soon("browser", "the page says that the cart had already changed", async () => (await text(t.page)).includes("your cart had already been changed"));
    t.check("database", "the model was asked nothing more after Stop", requests() === asked, requests() - asked);
    await orders(t, 0);
  } },
  { id: 11, title: "Reload and recovery", messages: 2, run: async (t) => {
    const { x } = t.pick;
    await seed(t, x.id, 2); await fresh(t);
    await t.begin(LONG); await firstWords(t, 0);
    await t.page.reload();
    await t.settle();
    const cut = (await t.me.db.turns()).at(-1)!;
    t.check("database", "the interrupted turn was stored", cut.finishedAt !== null, cut.status);
    await t.soon("browser", "the question is there once after the reload", async () => (await text(t.page)).split("In about 120 words").length === 2);
    if (cut.status === "CANCELLED") await t.soon("browser", "the page says that the reply was stopped", async () => (await text(t.page)).includes("Stopped."));
    await panelShows(t, x.name, 2);
    await t.say("What is in my cart right now?");
    t.check("browser", "the conversation goes on, and the answer names the dish", (await chat(t.page).locator(".prose-chat").last().innerText()).toLowerCase().includes(dishOf(x.name).toLowerCase()));
    t.check("database", "both questions and both answers are stored in one conversation", (await t.me.db.messages()).map((m) => m.role).join() === "user,assistant,user,assistant" && new Set((await t.me.db.turns()).map((u) => u.conversationId)).size === 1);
    await cartIs(t, "the cart is unchanged", [[x.id, 2]]);
    if (cut.status !== "CANCELLED") throw new Blocked("the reply finished before the page was reloaded, so interrupting one was not tested");
  } },
  { id: 12, title: "Tracking and cancelling", messages: 2, run: async (t) => {
    await seed(t, t.pick.x.id); await fresh(t);
    await side(t.page).getByRole("button", { name: "Review order" }).click(); await confirmButton(t).click(); await orderShown(t);
    const [placed] = await orders(t, 1);
    // One real step of the order simulator, without waiting for its timer.
    await t.b.stack.prisma.order.update({ where: { id: placed!.id }, data: { nextTransitionAt: new Date(0) } }); await advanceOrders(t.b.stack.ctx);
    const seen = await t.say("Where is my order?");
    t.check("browser", "track_order returned the real status", ok(seen, "track_order").some((x) => { const o = x.data as { order_id: string; status: string }; return o.order_id === placed!.id && o.status === "ACCEPTED"; }), seen.map((x) => x.name));
    await t.soon("browser", "the panel shows the same status", async () => (await tracking(t.page).locator('[aria-current="step"]').innerText()).includes("Accepted by the restaurant"));
    const tools = await t.say("Please cancel my order.");
    t.check("browser", "cancel_order succeeded", ok(tools, "cancel_order").length === 1, tools.map((x) => [x.name, x.status]));
    await t.soon("browser", "the panel shows that it is cancelled", async () => (await tracking(t.page).getByRole("heading", { name: "Order cancelled" }).count()) === 1);
    const [o] = await orders(t, 1);
    t.check("database", "the order is cancelled, after being accepted", o!.status === "CANCELLED" && o!.events.map((e) => e.status).join() === "PLACED,ACCEPTED,CANCELLED", o!.events.map((e) => e.status));
  } },
  { id: 13, title: "No duplicate orders", messages: 3, run: async (t) => {
    await seed(t, t.pick.x.id); await fresh(t);
    const c = await checkout(t);
    await t.say("Yes, place the order.");
    const [o] = await orders(t, 1); await orderShown(t);
    t.check("database", "it used the confirmation that was shown", o!.confirmationId === c.id);
    await t.say("Yes, place the order.");
    await orders(t, 1);
    const codes = await postConfirm(t.page, c.id, 5);
    t.check("browser", "five more attempts are all refused", codes.every((x) => x === "CONFIRMATION_CONSUMED"), codes);
    await orders(t, 1);
  } },
  { id: 14, title: "ModelResponse evidence", messages: 1, run: async (t) => {
    await t.say("Hello! Reply with one short sentence.");
    // Everything in this run so far: what the gate saw on the wire against what Genie stored.
    const wire = t.budget.entries.filter((e) => e.outcome?.response_id);
    const rows = await t.b.stack.prisma.modelResponse.findMany({ include: { turn: true } });
    const byId = new Map(rows.map((r) => [r.responseId, r]));
    t.check("database", "every response seen on the wire is stored, and no other", wire.length > 0 && rows.length === wire.length && wire.every((e) => byId.has(e.outcome!.response_id)), `${wire.length} on the wire, ${rows.length} stored`);
    const wrong = wire.filter((e) => { const r = byId.get(e.outcome!.response_id)!; return r.model !== e.outcome!.model || r.endpoint !== e.host || r.requestedModel !== e.model || r.status !== e.outcome!.status; });
    t.check("database", "model, endpoint and status agree", wrong.length === 0, wrong.map((e) => [e.outcome, byId.get(e.outcome!.response_id)?.status]));
    t.check("database", "each belongs to its conversation and turn", rows.every((r) => r.provider === "openai" && r.turn.conversationId === r.conversationId && r.at instanceof Date));
    const mine = (await t.me.db.turns()).at(-1)!;
    t.check("browser", "the reply is shown", (await chat(t.page).locator(".prose-chat").count()) === 1 && mine.responses.length > 0);
  } },
];
