import OpenAI, { toFile } from "openai";

/** The only speech model OpenAI recommends for recordings. Its older ones shut down in February 2027. */
export const TRANSCRIBE_MODEL = "gpt-transcribe";
/** USD per minute of audio, list price as of December 2026. For estimates only. */
export const TRANSCRIBE_USD_PER_MINUTE = 0.0045;

/** Asks for spelling and script only. The model must not translate, tidy up or answer. */
const PROMPT = "A customer in India ordering food in Hinglish: Hindi and English mixed in one sentence. Write exactly what is said, in Roman letters, never in Devanagari. Do not translate. Write prices as digits.";
/** Words that are easily misheard. Fixed, so nothing written by a restaurant or typed by a user is ever sent along. */
const KEYWORDS = [
  "biryani", "paneer", "masala dosa", "idli sambar", "medu vada", "vada pav", "pav bhaji", "pani puri", "bhel puri", "dabeli", "chole bhature", "dal makhani", "aloo paratha",
  "rogan josh", "kadai paneer", "thali", "khichdi", "upma", "gulab jamun", "rasmalai", "chikki", "Jain", "tiffin", "tadka", "darbar", "chaat", "rupees", "mat karna", "nahi",
];

export interface Transcript { text: string; /** The model was unsure of much of it. A hint for the person reading it, and nothing else. */ unsure: boolean }
export interface Transcriber { transcribe(wav: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<Transcript> }

/** Below this average certainty per token, the person is told to look closely. A guess: it has not been calibrated on real recordings. */
const SURE = 0.75;

export class OpenAiTranscriber implements Transcriber {
  /** No automatic repeats: each one could be billed. The person can try again. */
  constructor(private readonly client = new OpenAI({ maxRetries: 0, timeout: 30_000 })) {}

  async transcribe(wav: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<Transcript> {
    const request = { model: TRANSCRIBE_MODEL, file: await toFile(wav, "speech.wav", { type: "audio/wav" }), prompt: PROMPT, response_format: "json" as const, include: ["logprobs" as const] };
    // `keywords` and `languages` are newer than the installed SDK's types, so they go in through `body`, as OpenAI documents.
    const r = await this.client.audio.transcriptions.create(request, { signal, body: { ...request, keywords: KEYWORDS, languages: ["hi", "en"] } });
    const logs = (r.logprobs ?? []).flatMap((l) => (typeof l.logprob === "number" ? [l.logprob] : []));
    return { text: r.text.replace(/\s+/g, " ").trim(), unsure: logs.length > 0 && Math.exp(logs.reduce((a, b) => a + b, 0) / logs.length) < SURE };
  }
}

/** Speech needs an OpenAI key, whichever model answers the chat. Null without one. */
export const transcriberFromEnv = (env: Record<string, string | undefined> = process.env): Transcriber | null => (env.OPENAI_API_KEY ? new OpenAiTranscriber() : null);
