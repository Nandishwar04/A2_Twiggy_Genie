import { AppError } from "@twiggy/shared";
import { accountProblem, isRateLimited, redactSecrets, transcriberFromEnv, TRANSCRIBE_MODEL, TRANSCRIBE_USD_PER_MINUTE } from "@twiggy/agent";
import { allowVoice } from "@/lib/limit";
import { commerce, handler, requireToken } from "@/lib/server";
import { MAX_BYTES, MAX_SAMPLES, MAX_SECONDS, RATE, decodeWav, encodeWav, isEmpty } from "@/lib/wav";

export const maxDuration = 45;

const tooLong = () => new AppError("VALIDATION_ERROR", `Recordings can be up to ${MAX_SECONDS} seconds long`);

/** Reads the body into memory, and stops as soon as it is too large, whatever its headers claim. */
async function readAudio(req: Request): Promise<Uint8Array> {
  if (Number(req.headers.get("content-length")) > MAX_BYTES) throw tooLong();
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  for (;;) {
    const { done, value } = (await reader?.read()) ?? { done: true };
    if (done || !value) break;
    if ((size += value.length) > MAX_BYTES) { await reader!.cancel(); throw tooLong(); }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

/**
 * Turns one recording into text and gives it back to the page. It starts no turn and touches no cart or order: what the person
 * then sends goes through /api/chat like anything typed. The audio stays in memory and is gone when this returns.
 */
export const POST = handler(async (req) => {
  const token = await requireToken();
  const { user } = await commerce<{ user: { id: string } }>("GET", "/api/auth/me", token);
  const transcriber = transcriberFromEnv();
  if (!transcriber) throw new AppError("UPSTREAM_ERROR", "Voice input needs OPENAI_API_KEY in .env. You can still type.");
  if (!allowVoice(user.id)) throw new AppError("RATE_LIMITED", "That’s a lot of recordings. Wait a minute, or type instead.");
  if (req.headers.get("content-type") !== "audio/wav") throw new AppError("VALIDATION_ERROR", "Expected a WAV recording");
  const samples = decodeWav(await readAudio(req));
  if (!samples) throw new AppError("VALIDATION_ERROR", "This recording could not be read");
  if (samples.length > MAX_SAMPLES) throw tooLong();
  if (isEmpty(samples)) throw new AppError("VALIDATION_ERROR", "I didn’t hear anything");
  try {
    // Written afresh, so that only checked audio leaves the server and nothing hidden in the file does.
    const heard = await transcriber.transcribe(encodeWav(samples), req.signal);
    const seconds = samples.length / RATE;
    return Response.json({ ...heard, seconds, cost_usd: (seconds / 60) * TRANSCRIBE_USD_PER_MINUTE }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (req.signal.aborted) throw new AppError("CONFLICT", "Cancelled");
    // Never the transcript, and never the error object, which can carry request headers.
    console.error("transcription failed:", (e as { status?: number }).status ?? "", redactSecrets(String((e as Error).message)));
    const problem = (e as { status?: number }).status === 404 ? "Voice input is not available on this OpenAI account." : accountProblem(e, { name: "openai", model: TRANSCRIBE_MODEL });
    throw new AppError("UPSTREAM_ERROR", problem ? `${problem} You can still type.` : isRateLimited(e) ? "Voice input is over its usage limit. Try again in a minute." : "I couldn’t turn that into text. Try again, or type instead.");
  }
});
