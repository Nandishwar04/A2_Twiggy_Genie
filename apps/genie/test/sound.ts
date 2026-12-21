/** Generated sound, 20 ms at a time. It has the rhythm and pitch of speech but is not speech, so it proves the logic and not how well real voices are heard. */
export const SOUND_RATE = 48_000;
const SIZE = SOUND_RATE / 50;
let seed = 1;
const random = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
const make = (ms: number, f: (t: number) => number) => {
  const total = Math.round(ms / 20);
  return Array.from({ length: total }, (_, k) => Float32Array.from({ length: SIZE }, (_, i) => f((k * SIZE + i) / SOUND_RATE)));
};
/** Four syllables a second: a hiss, then a pitched vowel, then a short dip. */
export const speech = (ms: number, level = 0.2) => make(ms, (t) => {
  const s = (t * 4) % 1;
  if (s < 0.15) return random() * level * 0.25;
  if (s > 0.85) return random() * 0.002;
  let v = 0; for (let h = 1; h <= 12; h++) v += Math.sin(2 * Math.PI * 140 * h * t) / h;
  return v * level * Math.sin(Math.PI * (s - 0.15) / 0.7);
});
export const quiet = (ms: number, level = 0.001) => make(ms, () => random() * level);
export const hiss = (ms: number, level = 0.1) => make(ms, () => random() * level);
export const music = (ms: number, level = 0.1) => make(ms, (t) => level * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 330 * t)));
/** Short hard clicks, five a second. */
export const typing = (ms: number, level = 0.5) => make(ms, (t) => ((t * 5) % 1 < 0.06 ? random() * level : random() * 0.001));
