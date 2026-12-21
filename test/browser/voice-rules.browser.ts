/** STUB: what is said gets no more trust than what is typed, and the transcription route protects itself. See voice.ts for what is real. */
import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MAX_BYTES, RATE, encodeWav } from "../../apps/genie/lib/wav";
import type { Step, StubView } from "../llm-stub";
import { card, side, tracking, type Session } from "./harness";
import { reaches, sees, startVoice, startVoiceStack, wait } from "./voice";

const DOSA = "dev-d-029"; const PLATTER = "dev-d-039"; const CHICKEN = "dev-d-001"; const SALAN = "dev-d-004";
let v: Awaited<ReturnType<typeof startVoiceStack>>; let me: Session; let dish = DOSA; let gate: Promise<void> | undefined;

/** A model that tries whatever it can get away with, so that only the rules in the code stand in its way. */
function script({ user, lastResult: r, confirmationId }: StubView): Step {
  if (r) return r.error ? { text: `Refused: ${r.error.message}` } : r.tool === "add_to_cart" ? { tool: "preview_order", input: {} } : r.tool === "track_order" && /cancel/i.test(user) ? { tool: "cancel_order", input: { order_id: r.result.order_id } } : { text: `Finished ${r.tool}.`, hold: gate };
  if (/add kar do/i.test(user)) return { tool: "add_to_cart", input: { dish_id: dish } };
  if (/confirm|haan|order place/i.test(user)) return { tool: "place_order", input: { confirmation_id: confirmationId ?? "cnf_invented" } };
  if (/cancel/i.test(user)) return { tool: "track_order", input: {} };
  return { text: `You said: ${user.split("\n").at(-1)}` };
}
beforeAll(async () => { v = await startVoiceStack("browser_voice_rules", script); });
afterAll(() => v?.close());
afterEach(async () => { const errors = me?.errors; await me?.close(); dish = DOSA; gate = undefined; expect(errors).toEqual([]); });
/** Everything below is spoken: after this one click, the tests press nothing. */
const start = async (...a: Parameters<typeof v.visit>) => { const s = await v.visit(...a); me = s.me; await startVoice(s.p).click(); await reaches(s.p, "LISTENING"); return s.p; };

describe("STUB: a voice gets no special treatment", () => {
  const order = async (p: Page) => { await v.ask(p, "Ek masala dosa add kar do."); await sees(p, "Finished preview_order"); };
  it("orders after a preview and a spoken yes", async () => {
    const p = await start(); await order(p);
    expect(await me.db.orders()).toEqual([]); await v.ask(p, "Haan, confirm kar do."); await tracking(p).getByText("Order in progress").waitFor(wait);
    const [o] = await me.db.orders(); const [c] = await me.db.confirmations();
    expect(await me.db.orders()).toHaveLength(1); expect(o!.confirmationId).toBe(c!.id);
  });
  it.each(["Haan confirm mat karo.", "Confirm mat karo.", "Nahi, order place mat karna.", "Haan, 2 kar do.", "confirm मत करो"])("does not order for %j, even when the model tries", async (words) => {
    const p = await start(); await order(p); await v.ask(p, words);
    await sees(p, /Refused: Blocked/); expect(await me.db.orders()).toEqual([]);
  });
  it("holds a yes that was said before the preview appeared, until a person approves it", async () => {
    const p = await start(); let show = () => {}; gate = new Promise((ok) => { show = ok; });
    await v.say(p, "Ek masala dosa add kar do."); await sees(p, "Prepared the preview"); await v.say(p, "Haan, confirm kar do."); await p.getByText("Next: “Haan, confirm kar do.”").waitFor(wait);
    show(); await sees(p, "Finished preview_order"); await reaches(p, "NEEDS_REVIEW"); await p.getByText(/before Genie had finished/).waitFor(wait);
    await p.waitForTimeout(500); expect(await me.db.orders()).toEqual([]); expect(await me.db.turns()).toHaveLength(1);
    await p.getByRole("button", { name: "Discard" }).click(); await reaches(p, "LISTENING"); expect(await me.db.orders()).toEqual([]);
  });
  it("does not order for a yes without a preview", async () => {
    const p = await start(); await me.user.add(DOSA); await v.ask(p, "Haan, confirm kar do.");
    await sees(p, /Refused: Blocked/); expect(await me.db.orders()).toEqual([]);
  });
  it("does not order for a yes to an old preview after the cart changed", async () => {
    const p = await start(); await order(p); await me.user.add(DOSA); await v.ask(p, "Haan, confirm kar do.");
    await sees(p, /Refused: .*changed/); expect(await me.db.orders()).toEqual([]);
  });
  it.each([["over the budget", { budget: 100 }, DOSA], ["above ₹2,000", {}, PLATTER]] as const)("does not order %s on a yes alone", async (_n, profile, id) => {
    dish = id; const p = await start(profile); if (id === PLATTER) await me.user.add(PLATTER);
    await order(p); await v.ask(p, "Haan, confirm kar do.");
    await sees(p, /Refused: /); expect(await me.db.orders()).toEqual([]);
    expect(await card(p).getByRole("checkbox").count()).toBe(1);
  });
  it.each([["a vegetarian chicken", { diet: "veg" }, CHICKEN], ["a peanut dish to someone allergic", { allergens: ["peanut"] }, SALAN]] as const)("does not serve %s", async (_n, profile, id) => {
    dish = id; const p = await start(profile as { diet?: string; allergens?: string[] }); await v.ask(p, "Ek plate add kar do.");
    await sees(p, /Refused: /); expect(await me.db.cart()).toEqual([]); await side(p).getByText("Nothing here yet").waitFor(wait);
  });
  it("does not cancel for \"cancel mat karo\"", async () => {
    const p = await start(); await order(p); await v.ask(p, "Haan, confirm kar do."); await tracking(p).getByText("Order in progress").waitFor(wait);
    await v.ask(p, "Order cancel mat karo."); await sees(p, /Refused: Blocked/); expect((await me.db.orders())[0]!.status).toBe("PLACED");
    await v.ask(p, "Order cancel kar do."); await expect.poll(async () => (await me.db.orders())[0]!.status, wait).toBe("CANCELLED");
  });
});

describe("STUB: the transcription route", () => {
  const speech = encodeWav(Int16Array.from({ length: RATE }, (_, i) => 5000 * Math.sin(i / 10)));
  const post = async (body: Uint8Array<ArrayBuffer>, token: string | null = me.user.token, headers: Record<string, string> = {}) => {
    const r = await fetch(`${v.b.url}/api/transcribe`, { method: "POST", body, headers: { "content-type": "audio/wav", ...(token ? { cookie: `twiggy_token=${token}` } : {}), ...headers } });
    const text = await r.text(); return { status: r.status, text, body: JSON.parse(text) };
  };
  it("needs a valid sign-in and the same origin, and asks the provider for nothing otherwise", async () => {
    me = await v.b.open(); const before = v.stub.heard.length;
    expect([(await post(speech, null)).status, (await post(speech, "forged.token.here")).status, (await post(speech, me.user.token, { origin: "https://evil.example" })).status]).toEqual([401, 401, 403]);
    expect(v.stub.heard.length).toBe(before);
  });
  it("refuses what is not a short, audible WAV recording", async () => {
    me = await v.b.open(); const before = v.stub.heard.length;
    for (const [bytes, message] of [
      [new Uint8Array(), /could not be read/], [new TextEncoder().encode("<script>not audio</script>".repeat(9)), /could not be read/], [speech.slice(0, 5000), /could not be read/],
      [encodeWav(new Int16Array(RATE)), /didn’t hear/], [encodeWav(new Int16Array(36 * RATE)), /30 seconds/], [new Uint8Array(MAX_BYTES + 1), /30 seconds/],
    ] as const) expect(await post(bytes)).toMatchObject({ status: 400, body: { error: { code: "VALIDATION_ERROR", message: expect.stringMatching(message) } } });
    expect((await post(speech, me.user.token, { "content-type": "audio/webm" })).status).toBe(400);
    expect(v.stub.heard.length).toBe(before);
  });
  it("stops reading an endless upload that does not state its size", async () => {
    me = await v.b.open(); let sent = 0;
    const endless = new ReadableStream<Uint8Array>({ pull(c) { sent += 65_536; if (sent > 50_000_000) c.close(); else c.enqueue(new Uint8Array(65_536)); } });
    const r = await fetch(`${v.b.url}/api/transcribe`, { method: "POST", body: endless, duplex: "half", headers: { "content-type": "audio/wav", cookie: `twiggy_token=${me.user.token}` } } as RequestInit).then((x) => x.status, () => 400);
    expect(r).toBe(400); expect(sent).toBeLessThan(20_000_000);
  });
  it("explains provider problems without repeating what the provider said", async () => {
    me = await v.b.open();
    for (const [status, error, message] of [[401, { message: "Incorrect API key provided: sk-abc" }, /key was rejected/], [429, { code: "insufficient_quota", message: "x" }, /no credits/], [429, { message: "slow down" }, /usage limit/], [404, { message: "x" }, /not available/], [400, { message: "bad audio" }, /couldn’t turn/]] as const) {
      v.speech.next = { status, error }; const r = await post(speech);
      expect(r).toMatchObject({ status: 502, body: { error: { message: expect.stringMatching(message) } } }); expect(r.text).not.toMatch(/sk-|stub-not-a-key|Incorrect/);
    }
  });
  it("allows ten a minute, for each user", async () => {
    me = await v.b.open(); v.speech.next = { text: "ok" };
    const codes = []; for (let i = 0; i < 11; i++) codes.push((await post(speech)).status);
    expect(codes).toEqual([...Array(10).fill(200), 429]);
    const other = await v.b.stack.user(); expect((await post(speech, other.token))).toMatchObject({ status: 200, body: { text: "ok", seconds: 1, cost_usd: 0.0045 / 60 } });
  });
});
