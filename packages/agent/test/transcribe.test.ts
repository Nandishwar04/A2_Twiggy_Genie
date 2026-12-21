/** STUB: checks what is sent and how answers are read. It says nothing about how well Hinglish is understood. */
import OpenAI from "openai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startLlmStub, type SpeechStep } from "../../../test/llm-stub";
import { OpenAiTranscriber, transcriberFromEnv } from "../src";

let stub: Awaited<ReturnType<typeof startLlmStub>>; let next: SpeechStep = {};
beforeAll(async () => { stub = await startLlmStub(() => ({ text: "" }), 0, () => next); });
afterAll(() => stub.close());
const wav = new Uint8Array([1, 2, 3]);
const hear = (s: SpeechStep, signal?: AbortSignal) => { next = s; return new OpenAiTranscriber(new OpenAI({ apiKey: "stub", baseURL: stub.url, maxRetries: 0 })).transcribe(wav, signal); };

describe("STUB: transcription request", () => {
  it("sends the audio with Hinglish hints, and returns the words unchanged", async () => {
    expect(await hear({ text: " Teen hundred rupees ke andar\nbest option batao. " })).toEqual({ text: "Teen hundred rupees ke andar best option batao.", unsure: false });
    const { fields, file, name, type } = stub.heard.at(-1)!;
    expect(fields).toMatchObject({ model: ["gpt-transcribe"], "languages[]": ["hi", "en"], "include[]": ["logprobs"], response_format: ["json"], prompt: [expect.stringMatching(/Roman letters.*Do not translate/)] });
    expect(fields["keywords[]"]).toEqual(expect.arrayContaining(["paneer", "biryani", "Jain"]));
    // One bad character makes the service refuse the whole request.
    for (const k of fields["keywords[]"]!) expect(k).not.toMatch(/[<>\r\n]/);
    expect([[...file], name, type]).toEqual([[1, 2, 3], "speech.wav", "audio/wav"]);
  });
  it("says when the model was unsure", async () => {
    expect((await hear({ text: "a", logprobs: [{ logprob: -0.01 }, { logprob: -0.05 }] })).unsure).toBe(false);
    expect((await hear({ text: "a", logprobs: [{ logprob: -0.01 }, { logprob: -1.5 }] })).unsure).toBe(true);
  });
  it("asks once only when the service fails", async () => {
    const before = stub.heard.length;
    await expect(hear({ status: 500, error: { message: "down" } })).rejects.toMatchObject({ status: 500 });
    expect(stub.heard.length - before).toBe(1);
  });
  it("needs an OpenAI key, whichever model answers the chat", () => {
    expect(transcriberFromEnv({})).toBeNull();
    expect(transcriberFromEnv({ ANTHROPIC_API_KEY: "x" })).toBeNull();
  });
});
