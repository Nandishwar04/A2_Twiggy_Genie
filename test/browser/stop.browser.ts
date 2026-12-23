/** STUB: a script plays the model's part. This tests Genie, not a model: nothing here is evidence of what a real one does. */
import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { withUserLock } from "../../apps/commerce-api/src/context";
import { STUB_MODEL, startLlmStub, type Step, type StubView } from "../llm-stub";
import { chat, openGenie, side, startBrowserStack, tracking, type BrowserStack, type Session } from "./harness";

const DOSA = "dev-d-029";
let b: BrowserStack; let me: Session; let stub: Awaited<ReturnType<typeof startLlmStub>>;
/** Holds the script's long replies open until the test lets go. */
let gate = Promise.resolve(); let letGo = () => {};
const holdReplies = () => { gate = new Promise((ok) => { letGo = ok; }); };

function script({ user, lastResult: r, confirmationId }: StubView): Step {
  if (/long story/.test(user)) return { text: "Once upon a time there was a dosa.", hold: gate };
  if (r) return r.tool === "add_to_cart" && /check out/.test(user) ? { tool: "preview_order", input: {} } : { text: `Finished ${r.tool}.` };
  if (/add a dosa|check out/.test(user)) return { tool: "add_to_cart", input: { dish_id: DOSA }, hold: gate };
  if (/^yes/.test(user) && confirmationId) return { tool: "place_order", input: { confirmation_id: confirmationId }, hold: gate };
  return { text: `You said: ${user.split("\n").at(-1)}` };
}
beforeAll(async () => { stub = await startLlmStub(script); b = await startBrowserStack("browser_stub", stub.url); });
afterAll(async () => { letGo(); await b?.close(); await stub?.close(); });
afterEach(async () => {
  letGo(); const errors = me.errors;
  // Whatever happened, every recorded answer must be recognisable as the stub's.
  for (const x of (await me.db.turns()).flatMap((t) => t.responses)) expect(x).toMatchObject({ provider: "openai", model: STUB_MODEL, endpoint: new URL(stub.url).host });
  await me.close(); expect(errors).toEqual([]);
});

const wait = { timeout: 10_000 };
const say = async (p: Page, text: string) => { await p.getByLabel("Message Genie").fill(text); await p.getByRole("button", { name: "Send" }).click(); };
const stop = (p: Page) => p.getByRole("button", { name: "Stop", exact: true }).click();
const idle = (p: Page) => p.getByRole("button", { name: "Send" }).waitFor(wait);
const sees = (p: Page, text: string | RegExp) => chat(p).getByText(text).first().waitFor(wait);
const times = async (p: Page, text: string) => (await chat(p).innerText()).split(text).length - 1;
const roles = async () => (await me.db.messages()).map((m) => m.role);
/** Sends a message and leaves the cart change or order it causes waiting inside the Commerce API until released. */
async function sayAndHold(p: Page, text: string) {
  holdReplies(); const before = stub.requests.length;
  await say(p, text);
  await expect.poll(() => stub.requests.length, wait).toBe(before + 1);
  let release!: () => void; let locked!: () => void;
  const until = new Promise<void>((ok) => { release = ok; }); const ready = new Promise<void>((ok) => { locked = ok; });
  const done = withUserLock(b.stack.ctx, me.id, async () => { locked(); await until; });
  await ready; letGo();
  return async () => { release(); await done; };
}

/** After a broken connection the order may finish before the server notices. Either way, the page must say what the stored turn says. */
async function toldTheTruth(p: Page) {
  await tracking(p).getByText("Order in progress").waitFor(wait); await idle(p);
  await expect.poll(async () => (await me.db.turns()).at(-1)!.status).not.toBe("RUNNING");
  await sees(p, (await me.db.turns()).at(-1)!.status === "CANCELLED" ? "your order had already been placed" : "Finished place_order");
  expect(await times(p, "Placed the order")).toBe(1);
  expect(await me.db.orders()).toHaveLength(1);
}

describe("STUB: Stop", () => {
  it("streams word by word, stops a reply part-way, and answers the next message at once", async () => {
    holdReplies(); me = await b.open(); const p = await me.visit(true);
    await say(p, "a long story"); await sees(p, "Once");
    expect(await chat(p).innerText()).not.toContain("dosa.");
    await stop(p); await sees(p, "Nothing was ordered and your cart was not changed"); await idle(p);
    await say(p, "hello"); await sees(p, "You said: hello"); await idle(p);
    expect(await chat(p).innerText()).not.toMatch(/another tab|could not be saved/);
    expect(await roles()).toEqual(["user", "assistant", "user", "assistant"]);
    const turns = await me.db.turns();
    expect(turns.map((t) => t.status)).toEqual(["CANCELLED", "COMPLETED"]);
    expect(turns.map((t) => t.responses.map((r) => r.status))).toEqual([["cancelled"], ["completed"]]);
    await p.reload(); await sees(p, "You said: hello");
    expect([await times(p, "a long story"), await times(p, "Nothing was ordered"), await times(p, "You said: hello")]).toEqual([1, 1, 1]);
  });
  it("shows a cart change that was already under way, and asks the model for nothing more", async () => {
    me = await b.open(); const p = await me.visit(true); const before = stub.requests.length; const release = await sayAndHold(p, "check out a dosa");
    try { await sees(p, "Updating the cart"); await stop(p); await p.getByRole("button", { name: "Stopping…" }).waitFor(wait); } finally { await release(); }
    await sees(p, "your cart had already been changed"); await idle(p);
    expect(await side(p).innerText()).toContain("Masala Dosa");
    expect(await me.db.cart()).toEqual([[DOSA, 1]]);
    expect(stub.requests.length - before).toBe(1);
    expect(await me.db.confirmations()).toEqual([]);
    expect((await me.db.turns())[0]!.status).toBe("CANCELLED");
  });
  const ready = async () => { me = await b.open(); const p = await me.visit(true); await say(p, "check out a dosa"); await sees(p, "Finished preview_order"); await idle(p); return p; };
  it("never calls an order stopped when it was placed", async () => {
    const p = await ready(); const release = await sayAndHold(p, "yes");
    try { await sees(p, "Placing the order"); await stop(p); await p.getByRole("button", { name: "Stopping…" }).waitFor(wait); } finally { await release(); }
    await sees(p, "your order had already been placed"); await idle(p);
    await tracking(p).getByText("Order in progress").waitFor(wait);
    expect(await me.db.orders()).toHaveLength(1); expect(await me.db.cart()).toEqual([]);
    await p.reload(); await sees(p, "your order had already been placed"); await tracking(p).getByText("Order in progress").waitFor(wait);
    // A second yes has nothing left to agree to.
    await say(p, "yes"); await idle(p);
    expect(await me.db.orders()).toHaveLength(1);
  });
  it("finds out what happened when the connection itself breaks", async () => {
    const p = await ready(); await p.route("**/api/chat/stop", (r) => r.abort()); const release = await sayAndHold(p, "yes");
    try { await sees(p, "Placing the order"); await stop(p); } finally { await release(); }
    await toldTheTruth(p);
  });
});

describe("STUB: typed answers to a preview", () => {
  it("orders nothing after no, and once after yes", async () => {
    me = await b.open(); const p = await me.visit(true);
    await say(p, "check out a dosa"); await sees(p, "Reply \"yes\" to place this order"); await idle(p);
    await say(p, "no"); await sees(p, "You said: no"); await idle(p);
    expect(await me.db.orders()).toEqual([]);
    await say(p, "yes"); await sees(p, "Finished place_order");
    await tracking(p).getByText("Order in progress").waitFor(wait);
    expect(await me.db.orders()).toHaveLength(1);
  });
});

describe("STUB: races", () => {
  it("keeps a message sent while a reload has cut off the reply before it", async () => {
    holdReplies(); me = await b.open(); const p = await me.visit(true);
    await say(p, "a long story"); await sees(p, "Once");
    await p.reload(); await say(p, "straight after"); await sees(p, "You said: straight after"); await idle(p);
    await expect.poll(roles).toEqual(["user", "assistant", "user", "assistant"]);
    expect((await me.db.turns()).map((t) => t.status)).toEqual(["CANCELLED", "COMPLETED"]);
    await expect.poll(() => times(p, "a long story")).toBe(1);
    expect(await times(p, "straight after")).toBe(2);
  });
  it("shows an order that was being placed when the page was reloaded", async () => {
    me = await b.open(); const p = await me.visit(true);
    await say(p, "check out a dosa"); await sees(p, "Finished preview_order"); await idle(p);
    const release = await sayAndHold(p, "yes");
    try { await sees(p, "Placing the order"); await p.reload(); } finally { await release(); }
    await toldTheTruth(p);
  });
  it("does not lose what is typed or sent while the history is still loading", async () => {
    me = await b.open(); const first = await me.visit(true); await say(first, "earlier"); await sees(first, "You said: earlier"); await idle(first);
    let release!: () => void; const until = new Promise<void>((ok) => { release = ok; });
    const p = await me.tab();
    await p.route("**/api/conversation", async (r) => { const answer = await r.fetch(); await until; await r.fulfill({ response: answer }); }, { times: 1 });
    await p.goto(b.url); await openGenie(p);
    await say(p, "too early"); await sees(p, "You said: too early"); await idle(p);
    await p.getByLabel("Message Genie").fill("a draft");
    release(); await sees(p, "You said: earlier");
    expect(await p.getByLabel("Message Genie").inputValue()).toBe("a draft");
    expect([await times(p, "You said: earlier"), await times(p, "You said: too early")]).toEqual([1, 1]);
    // It continued the same conversation, although the page did not know its id yet.
    expect(await roles()).toEqual(["user", "assistant", "user", "assistant"]);
    expect(await b.stack.prisma.conversation.count({ where: { userId: me.id } })).toBe(1);
  });
  it("answers two tabs in turn and keeps both", async () => {
    me = await b.open(); const [p, q] = [await me.visit(true), await me.visit(true)];
    await Promise.all([say(p, "from one"), say(q, "from two")]);
    await Promise.all([sees(p, "You said: from one"), sees(q, "You said: from two")]);
    await Promise.all([idle(p), idle(q)]);
    expect(await roles()).toEqual(["user", "assistant", "user", "assistant"]);
    const m = await me.db.messages();
    expect([m[0]!.turn, m[2]!.turn]).toEqual([m[1]!.turn, m[3]!.turn]);
    await p.reload(); await sees(p, "You said: from one"); await sees(p, "You said: from two");
  });
  it("says so when a server died before it could answer", async () => {
    me = await b.open(); const turn = crypto.randomUUID();
    await me.user.post("/api/turns", { turn_id: turn, message: { id: `q-${turn}`, turn, role: "user", parts: [{ kind: "text", text: "unanswered" }] } });
    await b.stack.prisma.turn.update({ where: { id: turn }, data: { leaseExpiresAt: new Date(0) } });
    const p = await me.visit(true); await sees(p, "This reply was interrupted");
    await say(p, "hello again"); await sees(p, "You said: hello again");
    expect(JSON.stringify(stub.requests.at(-1)!.body.input)).toContain("Your previous reply was interrupted");
  });
});
