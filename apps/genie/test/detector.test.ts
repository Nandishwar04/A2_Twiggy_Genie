import { describe, expect, it } from "vitest";
import { SpeechDetector, TUNING, type Segment } from "../lib/detector";
import { SOUND_RATE, hiss, music, quiet, speech, typing } from "./sound";

function run(...parts: Float32Array[][]) {
  const d = new SpeechDetector(SOUND_RATE); const found: Segment[] = []; let now = 0; let begun: number | null = null;
  for (const f of parts.flat()) { now += 20; const s = d.push(f, now); if (d.speaking && begun === null) begun = now; if (s) found.push(s); }
  return { d, found, begun, seconds: found.map((s) => s.frames.length / 50) };
}
describe("speech detection, on generated sound", () => {
  it("hears nothing in silence", () => { const r = run(quiet(20_000)); expect([r.found, r.d.speaking]).toEqual([[], false]); });
  it("starts within 400 ms, ends after the pause, and keeps the first sound but not the long pause", () => {
    const r = run(quiet(2000), speech(2000), quiet(1400));
    expect(r.found).toHaveLength(1); expect(r.begun! - 2000).toBeLessThanOrEqual(400);
    expect(r.found[0]!.startedAt).toBeGreaterThanOrEqual(1980); expect(r.found[0]!.startedAt).toBeLessThanOrEqual(2150);
    expect(r.seconds[0]).toBeGreaterThan(2.2); expect(r.seconds[0]).toBeLessThan(2.9);
  });
  it("keeps a sentence together over short pauses, and splits at long ones", () => {
    expect(run(quiet(1000), speech(1000), quiet(500), speech(800), quiet(900), speech(1000), quiet(1500)).found).toHaveLength(1);
    expect(run(quiet(1000), speech(1000), quiet(1500), speech(1000), quiet(1500), speech(700), quiet(1500)).found).toHaveLength(3);
  });
  it("hears a short word, and a quiet voice", () => {
    expect(run(quiet(1000), speech(500), quiet(1500)).found).toHaveLength(1);
    expect(run(quiet(1000), speech(1500, 0.02), quiet(1500)).found).toHaveLength(1);
  });
  it("ignores hiss, typing, a bang, and a noise that suddenly begins", () => {
    expect(run(hiss(20_000)).found).toEqual([]); expect(run(quiet(2000), hiss(20_000)).found).toEqual([]);
    expect(run(quiet(1000), typing(20_000)).found).toEqual([]); expect(run(quiet(1000), hiss(150, 0.9), quiet(3000)).found).toEqual([]);
  });
  it("still hears a voice over a steady noise, and ends when only the noise is left", () => {
    expect(run(hiss(5000, 0.02), speech(2000), hiss(2500, 0.02)).found).toHaveLength(1);
    // The noise begins while the person is speaking, so it was never learned.
    const r = run(quiet(2000), speech(2000), hiss(2500, 0.08)); expect(r.found).toHaveLength(1); expect(r.found[0]!.long).toBe(false);
  });
  it("cuts off at the longest length, says so, and then treats a steady sound as background", () => {
    const r = run(quiet(1000), music(90_000)); expect(r.found.map((s) => s.long)).toEqual([true]);
    expect(r.found[0]!.frames).toHaveLength(TUNING.most);
  });
});
