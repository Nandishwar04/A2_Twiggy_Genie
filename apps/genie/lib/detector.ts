import { MAX_SECONDS } from "./wav";

/** In frames of 20 ms. First guesses, checked against generated sound only. */
const frames = (ms: number) => ms / 20;
export const TUNING = {
  /** Speech starts when this much of the last `startWindow` was loud, and part of it had a voice's pitch. */
  start: frames(200), startWindow: frames(300), startVoiced: frames(100),
  /** Kept from before the start, so that the first sound is not cut off. */
  before: frames(500),
  /** A pause this long ends it. Shorter ones are part of the sentence. */
  pause: frames(1100), /** How much of that pause is kept. */ after: frames(300),
  /** Loud sound with no voice in it for this long ends it too: a fan or traffic that began meanwhile. */
  noVoice: frames(1500),
  /** Less speech than this is a cough or a knock. A bare "haan" is about 300 ms. */
  least: frames(300),
  most: MAX_SECONDS * 50,
  /** In dB: above the learned background, and never below an absolute level. The gap between start and stay avoids flicker. */
  startAbove: 10, stayAbove: 6, startLevel: -46, stayLevel: -50,
};

export interface Segment { frames: Float32Array[]; /** The first loud sound, not the silence kept before it. */ startedAt: number; /** It was cut off at the longest length, so it may be music or television. */ long: boolean }

/**
 * Finds where speech starts and ends, from loudness above a background it keeps learning, and from pitch. Pitch tells a voice from
 * hiss, typing and bangs. It does not tell a voice from music, or one person from another.
 */
export class SpeechDetector {
  private recent: { frame: Float32Array; loud: boolean; voiced: boolean }[] = [];
  private segment: { frames: Float32Array[]; levels: number[]; startedAt: number; speech: number; quiet: number; unvoiced: number } | null = null;
  private background = -60;
  private last: Float32Array | null = null;
  constructor(private readonly rate: number) {}

  get speaking() { return this.segment !== null; }
  /** Forgets everything heard so far, but not the background. */
  reset() { this.recent = []; this.segment = null; this.last = null; }

  /** Takes 20 ms of sound that ended at `now` (milliseconds). Returns a segment when one is complete. */
  push(frame: Float32Array, now: number): Segment | null {
    const level = loudness(frame);
    const voiced = level > TUNING.stayLevel && hasPitch(this.last, frame, this.rate);
    this.last = frame;
    const s = this.segment;
    if (!s) {
      const loud = level > Math.max(this.background + TUNING.startAbove, TUNING.startLevel);
      if (level < this.background) this.background = Math.max(-70, this.background + (level - this.background) * 0.3);
      else if (!voiced) this.background += (level - this.background) * 0.02;
      this.recent.push({ frame, loud, voiced: loud && voiced });
      if (this.recent.length > TUNING.before) this.recent.shift();
      const window = this.recent.slice(-TUNING.startWindow);
      const count = window.filter((r) => r.loud).length;
      if (count >= TUNING.start && window.filter((r) => r.voiced).length >= TUNING.startVoiced) {
        this.segment = { frames: this.recent.map((r) => r.frame), levels: [], startedAt: now - (window.length - window.findIndex((r) => r.loud)) * 20, speech: count, quiet: 0, unvoiced: 0 };
        this.recent = [];
      }
      return null;
    }
    s.frames.push(frame); s.levels.push(level);
    if (level > Math.max(this.background + TUNING.stayAbove, TUNING.stayLevel)) { s.speech++; s.quiet = 0; } else s.quiet++;
    s.unvoiced = voiced ? 0 : s.unvoiced + 1;
    if (s.quiet >= TUNING.pause || s.unvoiced >= TUNING.noVoice) return this.finish();
    if (s.frames.length < TUNING.most) return null;
    // Whatever went on this long is the background from now on.
    this.background = Math.min(-20, s.levels.sort((a, b) => a - b)[Math.floor(s.levels.length / 5)]!);
    return this.finish(true);
  }

  /** Ends the current segment now. Null if there was none, or too little speech in it. */
  finish(long = false): Segment | null {
    const s = this.segment;
    this.reset();
    if (!s || s.speech < TUNING.least) return null;
    return { frames: s.frames.slice(0, s.frames.length - Math.max(0, s.quiet - TUNING.after)), startedAt: s.startedAt, long };
  }
}

/** In dB, where 0 is as loud as it gets. */
export function loudness(frame: Float32Array): number {
  let sum = 0;
  for (const x of frame) sum += x * x;
  return 10 * Math.log10(sum / frame.length + 1e-10);
}

/** Whether 40 ms of sound repeats itself 75 to 400 times a second, as a voice does. Works on about 8,000 samples a second to stay cheap. */
function hasPitch(before: Float32Array | null, frame: Float32Array, rate: number): boolean {
  if (!before) return false;
  const step = Math.max(1, Math.round(rate / 8000)); const slow = rate / step;
  const x: number[] = [];
  for (const part of [before, frame]) for (let i = 0; i + step <= part.length; i += step) { let sum = 0; for (let j = i; j < i + step; j++) sum += part[j]!; x.push(sum / step); }
  const mean = x.reduce((a, b) => a + b, 0) / x.length;
  const longest = Math.floor(slow / 75); const n = x.length - longest;
  for (let lag = Math.ceil(slow / 400); lag <= longest; lag++) {
    let both = 0; let a = 0; let b = 0;
    for (let i = 0; i < n; i++) { const p = x[i]! - mean; const q = x[i + lag]! - mean; both += p * q; a += p * p; b += q * q; }
    if (both > 0.6 * Math.sqrt(a * b) && both > 0) return true;
  }
  return false;
}
