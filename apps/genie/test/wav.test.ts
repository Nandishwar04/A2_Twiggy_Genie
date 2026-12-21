import { describe, expect, it } from "vitest";
import { MAX_BYTES, MAX_SAMPLES, RATE, decodeWav, encodeWav, isEmpty, toSamples } from "../lib/wav";

const tone = (seconds: number, level = 5000) => Int16Array.from({ length: seconds * RATE }, (_, i) => level * Math.sin(i / 10));
const changed = (at: number, value: number) => { const w = encodeWav(tone(1)); w[at] = value; return w; };

describe("WAV", () => {
  it("reads back exactly what it wrote", () => { expect(decodeWav(encodeWav(tone(1)))).toEqual(tone(1)); });
  it("reads a file with extra chunks, as other programs write them", () => {
    const w = encodeWav(tone(1)); const extra = new Uint8Array([...new TextEncoder().encode("LIST"), 3, 0, 0, 0, 1, 2, 3, 0]);
    expect(decodeWav(new Uint8Array([...w.subarray(0, 36), ...extra, ...w.subarray(36)]))).toEqual(tone(1));
  });
  it.each<[string, Uint8Array]>([
    ["nothing", new Uint8Array()], ["text", new TextEncoder().encode("this is certainly not a recording of anything at all")],
    ["a WebM file", new Uint8Array(100).fill(0x1a)], ["a header alone, promising more", encodeWav(tone(1)).slice(0, 44)], ["a cut-off file", encodeWav(tone(1)).slice(0, -2)],
    ["stereo", changed(22, 2)], ["another sample rate", changed(24, 1)], ["compressed audio", changed(20, 85)], ["8-bit audio", changed(34, 8)],
  ])("refuses %s", (_n, bytes) => expect(decodeWav(bytes)).toBeNull());
  it("fits the longest recording under the size limit", () => { expect(encodeWav(new Int16Array(MAX_SAMPLES)).length).toBeLessThan(MAX_BYTES); });
  it("mixes channels and clips instead of wrapping round", () => { expect([...toSamples([new Float32Array([1, 0, 2]), new Float32Array([0, 0, 2])])]).toEqual([16384, 0, 32767]); });
  it("tells speech from silence", () => {
    expect([isEmpty(tone(1)), isEmpty(tone(1, 400)), isEmpty(tone(1, 20)), isEmpty(new Int16Array(RATE)), isEmpty(tone(0.1)), isEmpty(new Int16Array())]).toEqual([false, false, true, true, true, true]);
    // A short word in a long pause is still speech.
    expect(isEmpty(Int16Array.from([...new Int16Array(RATE), ...tone(0.2), ...new Int16Array(RATE)]))).toBe(false);
  });
});
