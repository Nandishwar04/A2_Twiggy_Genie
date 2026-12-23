/**
 * STUB voice: the browser, its audio processing, the speech detector and the servers are real. The microphone is generated sound, or a refusal, because
 * headless Chrome could not open even its own pretend one, and a script decides what was "heard". Nothing in these tests shows how well Hinglish is understood.
 */
import type { Page } from "playwright-core";
import { expect } from "vitest";
import { startLlmStub, type SpeechStep, type Step, type StubView } from "../llm-stub";
import { chat, startBrowserStack, type BrowserStack } from "./harness";

export const wait = { timeout: 10_000 };
/** The part of the panel with the message box, where Voice Mode reports. */
export const talkForm = (p: Page) => p.getByRole("form", { name: "Talk to Genie" });
export const box = (p: Page) => p.getByLabel("Message Genie");
export const startVoice = (p: Page) => p.getByRole("button", { name: "Start Voice Mode" });
export const stopVoice = (p: Page) => p.getByRole("button", { name: "Stop Voice Mode" });
/** The state the page shows, or null when Voice Mode is off. */
export const state = async (p: Page) => { const s = p.locator("[data-voice-state]"); return (await s.count()) ? s.getAttribute("data-voice-state") : null; };
export const reaches = (p: Page, s: string | null) => expect.poll(() => state(p), wait).toBe(s);
export const sees = (p: Page, text: string | RegExp) => chat(p).getByText(text).first().waitFor(wait);

/**
 * Runs in the page. The microphone is generated sound that is silent until `talk(ms)`, with a voice's pitch and rhythm but no words. Counts
 * requests for it and keeps the streams, to see that it really goes off. Uses no audio device: opening many jams Chrome.
 */
function microphone(kind: "granted" | "refused") {
  const w = globalThis as any; w.asked = 0; w.streams = []; let until = 0;
  w.talk = (ms: number) => { until = performance.now() + ms; };
  w.navigator.mediaDevices.getUserMedia = async () => {
    w.asked++;
    if (kind === "refused") throw new w.DOMException("Permission denied", "NotAllowedError");
    const track = new w.MediaStreamTrackGenerator({ kind: "audio" }); const writer = track.writable.getWriter();
    const rate = 48_000; const size = 960; const from = performance.now(); let n = 0;
    const timer = setInterval(() => {
      if (track.readyState === "ended") return clearInterval(timer);
      for (; (n * size) / rate < (performance.now() - from) / 1000 + 0.05; n++) {
        const talking = performance.now() < until;
        const data = Float32Array.from({ length: size }, (_, i) => {
          const at = (n * size + i) / rate; const s = (at * 4) % 1;
          if (!talking || s > 0.85) return (Math.random() - 0.5) * 0.002;
          let v = 0; for (let h = 1; h <= 8; h++) v += Math.sin(2 * Math.PI * 140 * h * at) / h;
          return 0.2 * v * Math.sin((Math.PI * s) / 0.85);
        });
        writer.write(new w.AudioData({ format: "f32", sampleRate: rate, numberOfFrames: size, numberOfChannels: 1, timestamp: (n * size * 1e6) / rate, data })).catch(() => {});
      }
    }, 10);
    const stream = new w.MediaStream([track]); w.streams.push(stream); return stream;
  };
}
export const asked = (p: Page) => p.evaluate(() => (globalThis as any).asked as number);
export const micOff = (p: Page) => p.evaluate(() => (globalThis as any).streams.every((s: any) => s.getTracks().every((t: any) => t.readyState === "ended")) as boolean);

export async function startVoiceStack(schema: string, script: (v: StubView) => Step) {
  const speech: { next: SpeechStep } = { next: {} };
  const stub = await startLlmStub(script, 0, () => speech.next);
  const b = await startBrowserStack(schema, stub.url);
  const talk = (p: Page, ms = 700) => p.evaluate((x) => (globalThis as any).talk(x), ms);
  /** Speaks while Voice Mode listens, and waits until the words have been transcribed. Presses nothing. */
  const say = async (p: Page, text: string, more: SpeechStep = {}) => {
    const before = stub.heard.length; speech.next = { text, ...more };
    await talk(p); await expect.poll(() => stub.heard.length, wait).toBe(before + 1);
  };
  /** Speaks, and waits until Genie has answered. */
  const ask = async (p: Page, text: string) => {
    const turns = chat(p).getByText(text, { exact: true }); const before = await turns.count();
    await say(p, text); await expect.poll(() => turns.count(), wait).toBeGreaterThan(before); await reaches(p, "LISTENING");
  };
  /** Opens the page for a new user, without starting Voice Mode. */
  const visit = async (profile: Parameters<BrowserStack["open"]>[0] = {}, kind: "granted" | "refused" = "granted") => {
    const me = await b.open(profile);
    await me.context.addInitScript(microphone, kind);
    return { me, p: await me.visit(true) };
  };
  return { b, stub, speech, talk, say, ask, visit, close: async () => { await b.close(); await stub.close(); } };
}
