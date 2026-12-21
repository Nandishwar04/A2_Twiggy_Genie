/** STUB: Voice Mode on the page. See voice.ts for what is real. The timing and error cases are in apps/genie/test/session.test.ts. */
import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { RATE, decodeWav } from "../../apps/genie/lib/wav";
import type { Session } from "./harness";
import { asked, box, micOff, reaches, sees, startVoice, startVoiceStack, state, stopVoice, wait } from "./voice";

let v: Awaited<ReturnType<typeof startVoiceStack>>; let me: Session;
let gate = Promise.resolve(); let letGo = () => {};
beforeAll(async () => { v = await startVoiceStack("browser_voice", ({ user }) => { const text = user.split("\n").at(-1)!; return { text: `You said: ${text}`, ...(/slowly/.test(text) ? { hold: gate } : {}) }; }); });
afterAll(async () => { letGo(); await v?.close(); });
afterEach(async () => { letGo(); const errors = me?.errors; await me?.close(); expect(errors).toEqual([]); });
const visit = async (...a: Parameters<typeof v.visit>) => { const s = await v.visit(...a); me = s.me; return s.p; };
const listen = async (...a: Parameters<typeof v.visit>) => { const p = await visit(...a); await startVoice(p).click(); await reaches(p, "LISTENING"); return p; };
const alert = (p: Page, text: string | RegExp) => p.locator("form").getByRole("alert").getByText(text).waitFor(wait);
const said = async () => (await me.db.messages()).filter((m) => m.role === "user").map((m) => m.parts[0]!.text);

describe("STUB: hands-free conversation", () => {
  it("asks for the microphone only when started, then sends several sentences in order without another click", async () => {
    const p = await visit(); expect(await asked(p)).toBe(0);
    await startVoice(p).click(); await reaches(p, "LISTENING");
    const phrases = ["Bhai mujhe ek veg restaurant dikhao.", "Teen hundred rupees ke andar.", "Cart dikhao."];
    for (const x of phrases) { await v.ask(p, x); await sees(p, `You said: ${x}`); }
    expect([await asked(p), await said(), await micOff(p)]).toEqual([1, phrases, false]);
    expect((await me.db.turns()).map((t) => t.status)).toEqual(["COMPLETED", "COMPLETED", "COMPLETED"]);
    const seconds = decodeWav(v.stub.heard.at(-1)!.file)!.length / RATE; expect(seconds).toBeGreaterThan(0.7); expect(seconds).toBeLessThan(2.5);
    await p.getByText(/Voice: \d+ s transcribed, about \$0\.000/).waitFor(wait);
    await stopVoice(p).click(); await reaches(p, null); expect(await micOff(p)).toBe(true);
  });
  it("sends no sound while nobody speaks", async () => {
    const p = await listen(); const before = v.stub.heard.length; await p.waitForTimeout(3000); expect([v.stub.heard.length - before, await state(p)]).toEqual([0, "LISTENING"]);
  });
  it("keeps what is said while Genie answers, and sends it next. Typing still works", async () => {
    const p = await listen(); gate = new Promise((ok) => { letGo = ok; });
    await v.say(p, "slowly please"); await sees(p, "You"); await v.say(p, "second"); await p.getByText("Next: “second”").waitFor(wait);
    expect(await said()).toEqual(["slowly please"]); letGo(); await sees(p, "You said: second"); await reaches(p, "LISTENING");
    await box(p).fill("typed"); await box(p).press("Enter"); await sees(p, "You said: typed"); expect(await said()).toEqual(["slowly please", "second", "typed"]);
  });
  it("stops while Genie answers: the answer arrives, the rest lands in the message box unsent, and nothing listens again", async () => {
    const p = await listen(); gate = new Promise((ok) => { letGo = ok; });
    await v.say(p, "slowly please"); await sees(p, "You"); await v.say(p, "second"); await p.getByText("Next: “second”").waitFor(wait);
    await p.getByRole("button", { name: "Stop Voice Mode" }).focus(); await p.keyboard.press("Enter");
    await reaches(p, null); expect([await box(p).inputValue(), await micOff(p)]).toEqual(["second", true]); await p.getByText("What you said last was not sent").waitFor(wait);
    letGo(); await sees(p, "You said: slowly please"); await v.talk(p); await p.waitForTimeout(500); expect([await said(), await asked(p)]).toEqual([["slowly please"], 1]);
    await p.getByRole("button", { name: "Send" }).click(); await sees(p, "You said: second"); expect(await p.getByText("What you said last was not sent").count()).toBe(0);
  });
  it("asks about unclear words, and lets them be edited", async () => {
    const p = await listen(); await v.say(p, "ek paneer brownie", { logprobs: [{ logprob: -2 }] }); await p.getByText("I’m not sure I heard this right.").waitFor(wait);
    expect(await me.db.turns()).toEqual([]); await p.getByRole("button", { name: "Edit" }).click();
    expect(await box(p).inputValue()).toBe("ek paneer brownie"); expect(await box(p).evaluate((e: any) => e === e.ownerDocument.activeElement)).toBe(true); expect(await micOff(p)).toBe(true);
  });
  it("turns off when the chat is left, keeping unsent words, and stays off after a reload", async () => {
    const p = await listen(); await v.say(p, "wait for me", { logprobs: [{ logprob: -2 }] }); await reaches(p, "NEEDS_REVIEW");
    await p.getByRole("tab", { name: "Browse" }).click(); expect(await micOff(p)).toBe(true); await p.getByRole("tab", { name: "Genie" }).click(); expect(await box(p).inputValue()).toBe("wait for me");
    await startVoice(p).click(); await reaches(p, "LISTENING"); await p.reload(); await startVoice(p).waitFor(wait); expect([await state(p), await asked(p)]).toEqual([null, 0]);
  });
  it("fits a phone", async () => {
    const p = await visit(); await p.setViewportSize({ width: 320, height: 640 }); const fits = () => p.evaluate(() => { const w = globalThis as any; return w.document.documentElement.scrollWidth <= w.innerWidth; });
    expect(await fits()).toBe(true); await startVoice(p).click(); await reaches(p, "LISTENING"); expect(await fits()).toBe(true);
    await v.say(p, "ek paneer brownie", { logprobs: [{ logprob: -2 }] }); await reaches(p, "NEEDS_REVIEW"); expect(await fits()).toBe(true);
  });
});

describe("STUB: when Voice Mode cannot go on", () => {
  it("explains a refused permission, and typing still works", async () => {
    const p = await visit({}, "refused"); await startVoice(p).click(); await alert(p, /can’t use the microphone\. Allow it/); expect(await state(p)).toBeNull();
    await box(p).fill("hello"); await p.getByRole("button", { name: "Send" }).click(); await sees(p, "You said: hello");
  });
  it("explains a browser that cannot listen", async () => {
    const p = await visit(); await p.evaluate(() => { delete (globalThis as any).AudioWorkletNode; }); await startVoice(p).click(); await alert(p, "This browser can’t listen continuously"); expect(await asked(p)).toBe(0);
  });
  it("says so when the microphone is taken away", async () => {
    const p = await listen(); await p.evaluate(() => { for (const s of (globalThis as any).streams) for (const t of s.getTracks()) { t.stop(); t.dispatchEvent(new (globalThis as any).Event("ended")); } });
    await alert(p, "The microphone was turned off or unplugged."); expect(await state(p)).toBeNull();
  });
  it("keeps the recording when transcription fails, and tries again only when asked", async () => {
    const p = await listen(); const before = v.stub.heard.length; await v.say(p, "", { status: 500, error: { message: "Bearer abc sk-secret123" } }); await alert(p, "I couldn’t turn that into text");
    expect(await p.locator("form").innerText()).not.toMatch(/secret|Bearer/); await p.waitForTimeout(700); expect(v.stub.heard.length - before).toBe(1);
    v.speech.next = { text: "Cart dikhao." }; await p.getByRole("button", { name: "Try again" }).click(); await sees(p, "You said: Cart dikhao."); expect(await said()).toEqual(["Cart dikhao."]);
    expect(v.b.log()).toContain("transcription failed: 500"); expect(v.b.log()).not.toMatch(/sk-secret|Bearer abc|stub-not-a-key|Cart dikhao/);
  });
  it("sends a message once, although the connection broke after it had arrived", async () => {
    const p = await listen(); await p.route("**/api/chat", async (r) => { await r.fetch(); await r.abort(); }, { times: 1 });
    await v.say(p, "ek dosa"); await sees(p, "You said: ek dosa"); await reaches(p, "LISTENING"); expect(await said()).toEqual(["ek dosa"]);
  });
  it("keeps the words when the message never arrived, and sends them once when told to", async () => {
    const p = await listen(); await p.route("**/api/chat", (r) => r.abort(), { times: 1 });
    await v.say(p, "ek dosa"); await alert(p, "This did not reach Genie."); await p.getByText("“ek dosa”").waitFor(wait); expect(await said()).toEqual([]);
    await p.getByRole("button", { name: "Try again" }).click(); await sees(p, "You said: ek dosa"); expect(await said()).toEqual(["ek dosa"]);
    expect(await p.getByRole("log").getByText("ek dosa", { exact: true }).count()).toBe(1);
  });
});
