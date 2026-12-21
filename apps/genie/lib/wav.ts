/** The one audio format used between the browser and the server: 16 kHz, mono, 16-bit WAV. Its length can be read from its size, so nobody can send more than they claim. */
export const RATE = 16_000;
/** The longest piece of speech. */
export const MAX_SECONDS = 30;
/** Leaves some room, so that the page and the server never disagree about the last moment. */
export const MAX_SAMPLES = (MAX_SECONDS + 5) * RATE;
/** Leaves room for a few extra header chunks. */
export const MAX_BYTES = MAX_SAMPLES * 2 + 8_192;
const MIN_SAMPLES = 0.3 * RATE;

export function encodeWav(samples: Int16Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  tag(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); tag(8, "WAVE");
  tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, "data"); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, s, true));
  return out;
}

/** The samples, or null for anything that is not exactly this format. */
export function decodeWav(bytes: Uint8Array): Int16Array | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let right = false;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = v.getUint32(at + 4, true); const from = at + 8;
    if (from + size > bytes.length) return null;
    if (tag(at) === "fmt ") {
      right = size >= 16 && v.getUint16(from, true) === 1 && v.getUint16(from + 2, true) === 1 && v.getUint32(from + 4, true) === RATE && v.getUint16(from + 14, true) === 16;
    } else if (tag(at) === "data") {
      return right && size % 2 === 0 ? Int16Array.from({ length: size / 2 }, (_, i) => v.getInt16(from + i * 2, true)) : null;
    }
    at = from + size + (size % 2);
  }
  return null;
}

/** Mixes the channels of decoded audio into one. */
export function toSamples(channels: Float32Array[]): Int16Array {
  return Int16Array.from({ length: channels[0]?.length ?? 0 }, (_, i) => {
    const x = channels.reduce((sum, c) => sum + c[i]!, 0) / channels.length;
    return Math.round(Math.max(-1, Math.min(1, x)) * 32_767);
  });
}

/** Too short, or no moment as loud as quiet speech. Speech models tend to invent words for silence, and charge for it. */
export function isEmpty(samples: Int16Array): boolean {
  if (samples.length < MIN_SAMPLES) return true;
  const frame = RATE / 20;
  for (let at = 0; at + frame <= samples.length; at += frame) {
    let sum = 0;
    for (let i = at; i < at + frame; i++) sum += samples[i]! ** 2;
    if (Math.sqrt(sum / frame) > 130) return false; // about -48 dBFS
  }
  return true;
}
