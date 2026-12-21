/** The controller with pretend parts: the microphone is generated sound, and the transcripts and Genie's answers are made up. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_WAITING, VoiceSession, type Heard, type Sent, type VoiceDeps } from "../lib/session";
import { SOUND_RATE, music, quiet, speech } from "./sound";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
interface Pending<T> { ok: (v: T) => void; fail: (e: Error) => void }

/** Each transcription and message stays open until the test answers it, unless `says` has an answer ready. */
function setup(over: Partial<VoiceDeps> = {}) {
  let now = 0; let mic: Parameters<VoiceDeps["openMic"]>[1] | null = null;
  const log = { opened: 0, closed: 0, muted: [] as boolean[], heard: [] as (Pending<Heard> & { signal: AbortSignal })[], sent: [] as (Pending<Sent> & { text: string; id: string })[], left: [] as string[], states: [] as string[] };
  const s = new VoiceSession({
    openMic: async (_signal, on) => { log.opened++; mic = on; return { rate: SOUND_RATE, mute: (m) => log.muted.push(m), close: async () => { log.closed++; } }; },
    encode: async (frames) => new Blob([new Uint8Array(frames.length)]),
    transcribe: (_a, signal) => new Promise((ok, fail) => log.heard.push({ ok, fail, signal })),
    send: (text, id, accepted) => { accepted(); s.setBusy(true); return new Promise((ok, fail) => log.sent.push({ text, id, ok: (v) => { ok(v); s.setBusy(false); }, fail })); },
    leftover: (t) => log.left.push(t), level: () => {}, problem: (e) => (e as Error).message, now: () => now, ...over,
  });
  s.subscribe(() => { const { state } = s.snapshot(); if (log.states.at(-1) !== state) log.states.push(state); });
  const play = async (...parts: Float32Array[][]) => { for (const f of parts.flat()) { now += 20; mic!.frame(f); } await settle(); };
  const say = () => play(speech(1000), quiet(1300));
  const answer = async (text: string, extra: Partial<Heard> = {}) => { log.heard.at(-1)!.ok({ text, unsure: false, seconds: 2, cost_usd: 0.001, ...extra }); await settle(); };
  const reply = async (how: Sent = "done") => { now += 20; log.sent.at(-1)!.ok(how); await settle(); };
  const start = async () => { await s.start(); await play(quiet(500)); };
  return { s, log, play, say, answer, reply, start, texts: () => log.sent.map((x) => x.text), state: () => s.snapshot().state, on: () => mic! };
}

describe("a voice session", () => {
  it("goes through its states over several turns without another click", async () => {
    const t = setup({ send: undefined as never }); const { log } = t; let accept = () => {}; let finish: (v: Sent) => void = () => {};
    (t.s as unknown as { deps: VoiceDeps }).deps.send = (_x, _i, a) => { accept = a; return new Promise((ok) => { finish = ok; }); };
    expect(t.state()).toBe("IDLE"); await t.start(); expect(log.opened).toBe(1);
    for (let i = 0; i < 3; i++) { await t.say(); await t.answer(`number ${i}`); accept(); finish("done"); await settle(); }
    const turn = ["LISTENING", "SPEECH_DETECTED", "LISTENING", "PROCESSING_AUDIO", "TRANSCRIBING", "SUBMITTING", "WAITING_FOR_GENIE"];
    const steps = log.states.filter((x, i, all) => !(x === "LISTENING" && all[i - 1] === "SPEECH_DETECTED"));
    const one = turn.filter((x, i) => !(x === "LISTENING" && i === 2));
    expect(steps).toEqual(["REQUESTING_PERMISSION", ...one, ...one, ...one, "LISTENING"]);
    t.s.stop(); await settle(); expect(log.states.slice(-2)).toEqual(["STOPPING", "IDLE"]); expect(log.closed).toBe(1);
    expect(t.s.snapshot()).toMatchObject({ seconds: 6, costUsd: 0.003 });
  });
  it("sends nothing at all for silence, however long", async () => { const t = setup(); await t.start(); await t.play(quiet(60_000)); expect([t.log.heard.length, t.state()]).toEqual([0, "LISTENING"]); });
  it("explains a refused microphone, and can be started again", async () => {
    let refuse = true; const t = setup(); const real = (t.s as any).deps.openMic;
    (t.s as any).deps.openMic = (...a: unknown[]) => (refuse ? Promise.reject(new Error("not allowed")) : real(...a));
    await t.s.start(); expect(t.s.snapshot()).toMatchObject({ state: "ERROR", active: false, error: "not allowed" });
    refuse = false; await t.s.start(); expect(t.s.snapshot()).toMatchObject({ state: "LISTENING", error: "" });
  });
  it("opens one microphone when started twice", async () => { const t = setup(); await Promise.all([t.s.start(), t.s.start()]); await t.s.start(); expect(t.log.opened).toBe(1); });
  it("turns off a microphone that was allowed only after stopping", async () => {
    let allow!: () => void; let closed = 0;
    const t = setup({ openMic: () => new Promise((ok) => { allow = () => ok({ rate: SOUND_RATE, mute: () => {}, close: async () => { closed++; } }); }) });
    void t.s.start(); expect(t.state()).toBe("REQUESTING_PERMISSION"); t.s.stop(); allow(); await settle();
    expect([closed, t.state()]).toEqual([1, "IDLE"]);
  });
});

describe("order and duplicates", () => {
  it("transcribes one at a time and sends one at a time, in order, while the person keeps talking", async () => {
    const t = setup(); await t.start(); await t.say(); await t.say(); await t.say();
    expect(t.log.heard).toHaveLength(1); await t.answer("one"); expect(t.texts()).toEqual(["one"]);
    await t.answer("two"); await t.answer("three"); expect(t.texts()).toEqual(["one"]); expect(t.s.snapshot().waiting).toEqual(["two", "three"]);
    await t.reply(); expect(t.texts()).toEqual(["one", "two"]); await t.reply(); await t.reply();
    expect(t.texts()).toEqual(["one", "two", "three"]); expect(new Set(t.log.sent.map((x) => x.id)).size).toBe(3); expect(t.log.heard).toHaveLength(3);
  });
  it("waits for a typed message to be answered", async () => {
    const t = setup(); await t.start(); t.s.setBusy(true); await t.say(); await t.answer("spoken"); expect(t.texts()).toEqual([]);
    t.s.setBusy(false); expect(t.texts()).toEqual(["spoken"]);
  });
  it("waits, without asking over and over, when the page turns out to be busy", async () => {
    let tries = 0; const t = setup({ send: async () => { tries++; return tries === 1 ? "busy" : "done"; } });
    await t.start(); await t.say(); await t.answer("x"); expect(tries).toBe(1); t.s.setBusy(true); t.s.setBusy(false); await settle(); expect(tries).toBe(2);
  });
  it("listens no further when too much is waiting, and goes on once it has caught up", async () => {
    const t = setup(); await t.start(); for (let i = 0; i < MAX_WAITING + 3; i++) await t.say();
    expect((t.s as any).queue).toHaveLength(MAX_WAITING); await t.answer("one"); await t.reply(); await t.play(quiet(200)); await t.say(); expect((t.s as any).queue).toHaveLength(MAX_WAITING);
  });
});

describe("when something goes wrong", () => {
  it("drops an empty transcript and goes on", async () => { const t = setup(); await t.start(); await t.say(); await t.answer(""); expect(t.texts()).toEqual([]); expect(t.s.snapshot()).toMatchObject({ state: "LISTENING", note: expect.stringMatching(/didn’t catch/) }); });
  it("keeps the recording when transcription fails, does not repeat it by itself, and starts nothing new meanwhile", async () => {
    const t = setup(); await t.start(); await t.say(); t.log.heard[0]!.fail(new Error("provider down")); await settle();
    expect(t.s.snapshot()).toMatchObject({ state: "ERROR", active: true, item: { error: "provider down" } });
    await t.say(); await vi.advanceTimersByTimeAsync(100); expect(t.log.heard).toHaveLength(1);
    t.s.retry(); await settle(); expect(t.log.heard).toHaveLength(2); await t.answer("hello"); expect(t.texts()).toEqual(["hello"]);
  });
  it.each([["unsent", true], ["unknown", true], ["failed", false]] as const)("keeps the words when a message is %s, and retries only when told to", async (how, sameId) => {
    const t = setup(); await t.start(); await t.say(); await t.answer("ek dosa"); await t.reply(how);
    expect(t.s.snapshot()).toMatchObject({ state: "ERROR", item: { text: "ek dosa" } }); expect(t.texts()).toHaveLength(1);
    t.s.retry(); await settle(); expect(t.texts()).toEqual(["ek dosa", "ek dosa"]);
    // The server accepts an id once, so the same id cannot become a second message.
    expect(t.log.sent[0]!.id === t.log.sent[1]!.id).toBe(sameId);
    await t.reply(); expect(t.state()).toBe("LISTENING");
  });
  it("stops, and says so, when the microphone goes away or the sound dries up", async () => {
    const t = setup(); await t.start(); t.on().lost(); await settle(); expect(t.s.snapshot()).toMatchObject({ state: "ERROR", active: false, error: expect.stringMatching(/unplugged/) });
    const u = setup(); await u.start(); await vi.advanceTimersByTimeAsync(5000); expect(u.s.snapshot()).toMatchObject({ active: false, error: expect.stringMatching(/stopped sending sound/) }); expect(u.log.closed).toBe(1);
  });
  it("does not listen while the page is hidden, handles what was already said, and resumes", async () => {
    const t = setup(); await t.start(); await t.play(speech(1000)); t.s.setHidden(true); await settle();
    expect(t.log.heard).toHaveLength(1); await t.say(); await vi.advanceTimersByTimeAsync(20_000); expect([t.log.heard.length, t.s.snapshot().active]).toEqual([1, true]);
    t.s.setHidden(false); expect(t.log.muted).toEqual([false, true, false]); await t.answer("one"); await t.reply(); await t.say(); expect(t.log.heard).toHaveLength(2);
  });
});

describe("stopping", () => {
  it("while recording: drops the sound", async () => { const t = setup(); await t.start(); await t.play(speech(1000)); expect(t.state()).toBe("SPEECH_DETECTED"); t.s.stop(); await t.play(quiet(2000)); expect([t.log.heard.length, t.log.closed]).toEqual([0, 1]); expect(t.s.snapshot().note).toMatch(/dropped/); });
  it("while transcribing: cancels the request and ignores its answer", async () => {
    const t = setup(); await t.start(); await t.say(); t.s.stop(); expect(t.log.heard[0]!.signal.aborted).toBe(true); await t.answer("late");
    expect([t.texts(), t.log.left, t.state()]).toEqual([[], [], "IDLE"]);
  });
  it("while Genie answers: sends nothing more, and hands back what was waiting", async () => {
    const t = setup(); await t.start(); await t.say(); await t.say(); await t.say(); await t.answer("one"); await t.answer("two"); await t.answer("three"); t.s.stop(); await t.reply();
    expect([t.texts(), t.log.left]).toEqual([["one"], ["two three"]]); expect(t.s.snapshot().note).toMatch(/message box/);
  });
  it("lets nothing from an old session into a new one", async () => {
    const t = setup(); await t.start(); await t.say(); const old = t.on(); t.s.stop(); await t.start(); await t.answer("old answer");
    for (const f of [...speech(1000), ...quiet(1500)]) old.frame(f); old.lost(); await settle();
    expect([t.texts(), t.log.heard.length, t.state()]).toEqual([[], 1, "LISTENING"]);
  });
});

describe("what is held back for a person to approve", () => {
  const heldFor = async (words: string, before: (t: ReturnType<typeof setup>) => Promise<void>, extra: Partial<Heard> = {}) => { const t = setup(); await t.start(); await before(t); await t.answer(words, extra); return t; };
  /** Said while Genie was still working on the first message, and delivered only afterwards. */
  const early = async (words: string) => { const t = await heldFor("add a dosa", (x) => x.say()); await t.say(); await t.answer(words); await t.reply(); return t; };
  it.each(["Haan, confirm karo.", "haan", "Yes", "ok confirm"])("holds %j when it was said before Genie finished", async (words) => {
    const t = await early(words); expect(t.texts()).toEqual(["add a dosa"]); expect(t.s.snapshot()).toMatchObject({ state: "NEEDS_REVIEW", item: { text: words, question: expect.stringMatching(/before Genie had finished/) } });
    t.s.approve(); await settle(); expect(t.texts()).toEqual(["add a dosa", words]);
  });
  it("sends a yes that was said after the reply, and anything else said early", async () => {
    const t = await heldFor("add a dosa", (x) => x.say()); await t.reply(); await t.say(); await t.answer("Haan, confirm karo."); expect(t.texts()).toHaveLength(2);
    expect((await early("Haan confirm mat karo.")).texts()).toHaveLength(2); expect((await early("Quantity two kar do.")).texts()).toHaveLength(2);
  });
  it("holds a yes said before a typed message was answered", async () => {
    const t = setup(); await t.start(); t.s.setBusy(true); await t.say(); await t.answer("Haan confirm"); t.s.setBusy(false); expect([t.texts(), t.state()]).toEqual([[], "NEEDS_REVIEW"]);
  });
  it("holds unclear words, and sends nothing if they are discarded", async () => {
    const t = await heldFor("ek paneer brownie", (x) => x.say(), { unsure: true }); expect(t.state()).toBe("NEEDS_REVIEW");
    t.s.discard(); expect([t.texts(), t.state()]).toEqual([[], "LISTENING"]); await t.say(); await t.answer("ek paneer biryani"); expect(t.texts()).toEqual(["ek paneer biryani"]);
  });
  it("hands unclear words to the message box to be edited", async () => { const t = await heldFor("ek paneer brownie", (x) => x.say(), { unsure: true }); t.s.stop(); expect([t.log.left, t.texts()]).toEqual([["ek paneer brownie"], []]); });
  it("holds half a minute without a pause, as from music", async () => { const t = await heldFor("la la la", (x) => x.play(music(32_000))); expect([t.texts(), t.state(), t.log.heard.length]).toEqual([[], "NEEDS_REVIEW", 1]); });
});
