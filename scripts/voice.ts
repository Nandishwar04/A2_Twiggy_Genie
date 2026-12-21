/** Measures transcription on real recordings of the ten phrases in voice-score.ts. Sends nothing without --live. See README, "Voice input". */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { MAX_SAMPLES, RATE, decodeWav, encodeWav, isEmpty } from "../apps/genie/lib/wav";
import { TRANSCRIBE_MODEL, TRANSCRIBE_USD_PER_MINUTE, redactSecrets, transcriberFromEnv } from "../packages/agent/src";
import { ROOT } from "./env";
import { UTTERANCES, scoreTranscript } from "./voice-score";

const live = process.argv.includes("--live");
const dir = process.argv.slice(2).find((a) => !a.startsWith("--"));
const clips = UTTERANCES.map((u, i) => {
  const file = dir ? resolve(dir, `${String(i + 1).padStart(2, "0")}.wav`) : null;
  const found = file !== null && existsSync(file);
  const samples = found ? decodeWav(readFileSync(file)) : null;
  const state = !found ? "missing" : !samples ? "not a 16 kHz mono 16-bit WAV" : samples.length > MAX_SAMPLES ? "too long" : isEmpty(samples) ? "silent" : "ready";
  return { n: i + 1, u, samples, state, seconds: (samples?.length ?? 0) / RATE };
});
for (const c of clips) console.log(`${String(c.n).padStart(2, "0")}.wav  ${c.state.padEnd(8)}  ${c.u.said}`);
const ready = clips.filter((c) => c.state === "ready");
const minutes = ready.reduce((s, c) => s + c.seconds, 0) / 60;
console.log(`\n${ready.length} of ${clips.length} ready, ${(minutes * 60).toFixed(1)} s of audio, about $${(minutes * TRANSCRIBE_USD_PER_MINUTE).toFixed(4)} with ${TRANSCRIBE_MODEL}.`);

async function measure() {
  const t = transcriberFromEnv();
  if (!t) throw new Error("OPENAI_API_KEY is not set");
  const results = [];
  for (const c of ready) {
    const started = Date.now();
    try {
      const heard = await t.transcribe(encodeWav(c.samples!));
      const r = { n: c.n, said: c.u.said, heard: heard.text, unsure: heard.unsure, ...scoreTranscript(c.u, heard.text), seconds: c.seconds, latency_ms: Date.now() - started };
      results.push(r);
      const notes = [r.missing.length ? `not heard: ${r.missing.join("; ")}` : "", r.roman ? "" : "not in Roman letters", r.flipped ? "YES AND NO SWAPPED" : ""].filter(Boolean);
      console.log(`${r.pass ? "PASS" : "FAIL"} ${c.n}: ${r.heard}  ${r.latency_ms} ms${notes.length ? `  [${notes.join(", ")}]` : ""}`);
    } catch (e) {
      const error = redactSecrets(String((e as Error).message));
      results.push({ n: c.n, said: c.u.said, pass: false, error });
      console.log(`FAIL ${c.n}: ${error}`);
    }
  }
  const passed = results.filter((r) => r.pass).length;
  const at = new Date().toISOString();
  const out = resolve(ROOT, `reports/voice-${at.replace(/[:.]/g, "-")}.json`);
  const real_model = !process.env.OPENAI_BASE_URL || new URL(process.env.OPENAI_BASE_URL).hostname === "api.openai.com";
  mkdirSync(resolve(ROOT, "reports"), { recursive: true });
  writeFileSync(out, JSON.stringify({ ran_at: at, model: TRANSCRIBE_MODEL, real_model, not_run: clips.filter((c) => c.state !== "ready").map((c) => ({ n: c.n, why: c.state })), passed, results }, null, 2));
  console.log(`\n${passed} of ${results.length} passed, ${clips.length - results.length} not run. ${out}`);
  process.exitCode = passed === clips.length ? 0 : 1;
}

if (!live) console.log("Dry run: nothing was sent. Add --live to transcribe them, which costs money.");
else if (ready.length) await measure();
else { console.error("There is nothing to send."); process.exitCode = 1; }
