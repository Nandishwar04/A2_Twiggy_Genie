/**
 * A local HTTP server that speaks the Anthropic Messages and OpenAI Responses streaming
 * formats, so the real SDKs, adapters, agent loop and UI can be exercised without a key.
 * It is a test double: it follows a tiny fixed script and says nothing about model quality.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** `hold` keeps a reply open until it settles: after the first word of a text, or before a tool call is sent. */
export type Step = ({ text: string } | { tool: string; input: unknown }) & { hold?: Promise<unknown>; /** Milliseconds between words. */ pace?: number };
export interface StubView { user: string; lastResult: { tool: string; result?: any; error?: any } | null; confirmationId: string | null }

/** Order-a-dosa script used by the UI check and the end-to-end test. */
export function dosaScript({ user, lastResult: r, confirmationId }: StubView): Step {
  if (!r) {
    if (/^make it two/i.test(user)) return { tool: "view_cart", input: {} };
    if (/yes|confirm/i.test(user) && confirmationId) return { tool: "place_order", input: { confirmation_id: confirmationId } };
    if (/where|track/i.test(user)) return { tool: "track_order", input: {} };
    return { tool: "search_restaurants", input: { query: "spicy", min_spice: 2, max_total: 300, max_eta_minutes: 30, exclude_allergens: ["peanut"], diet: "veg" } };
  }
  if (r.error || r.result.results?.length === 0) return { text: `That did not work: ${r.error?.message ?? "nothing matches"}` };
  if (r.tool === "search_restaurants") return { tool: "add_to_cart", input: { dish_id: r.result.results[0].dishes[0].dish_id, exclude_allergens: ["peanut"] } };
  if (r.tool === "view_cart") return { tool: "add_to_cart", input: { dish_id: r.result.items[0].dish_id, quantity: 2, mode: "set" } };
  if (r.tool === "add_to_cart") return { tool: "preview_order", input: {} };
  if (r.tool === "preview_order") return { text: `That comes to **₹${r.result.total}** and arrives in about ${r.result.eta_minutes} minutes. Shall I place it?` };
  if (r.tool === "place_order") return { text: "Your order is in. I'll keep an eye on it." };
  return { text: `Your order is ${r.result.status}.` };
}

/** Reported instead of the requested model, so that a stub can never be read as evidence of a real one. */
export const STUB_MODEL = "STUB-scripted-not-a-model";

/** What the stub "hears". It never listens to the audio. */
export interface SpeechStep { text?: string; logprobs?: { logprob: number }[]; /** An error instead. */ status?: number; error?: object; hold?: Promise<unknown> }
export interface SpeechRequest { fields: Record<string, string[]>; file: Uint8Array; type: string; name: string }

export async function startLlmStub(script: (v: StubView) => Step, port = 0, speech: () => SpeechStep = () => ({ text: "" })) {
  /** Kept apart from `requests`, which counts what the chat model was asked. */
  const heard: SpeechRequest[] = [];
  const requests: { path: string; body: any }[] = [];
  let n = 0;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const path = req.url!.split("?")[0]!;
    if (path.endsWith("/audio/transcriptions")) {
      const form = await new Response(Buffer.concat(chunks), { headers: { "content-type": req.headers["content-type"]! } }).formData();
      const file = form.get("file") as File; const fields: Record<string, string[]> = {};
      form.forEach((v, k) => { if (typeof v === "string") (fields[k] ??= []).push(v); });
      heard.push({ fields, file: new Uint8Array(await file.arrayBuffer()), type: file.type, name: file.name });
      const { status = 200, error, hold, text = "", logprobs } = speech();
      await hold;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(status === 200 ? { text, languages: [{ code: "hi" }, { code: "en" }], ...(logprobs ? { logprobs } : {}) } : { error }));
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    requests.push({ path, body });
    const anthropic = path.endsWith("/messages");
    const items: any[] = anthropic ? body.messages : body.input;

    // Reduce either history format to the same small view.
    let user = ""; let lastResult: StubView["lastResult"] = null; let confirmationId: string | null = null;
    const names = new Map<string, string>();
    const result = (id: string, text: string) => {
      const d = JSON.parse(text);
      lastResult = { tool: names.get(id) ?? "?", result: d.result, error: d.error };
      if (d.result?.confirmation_id) confirmationId = d.result.confirmation_id;
    };
    for (const m of items) {
      if (m.type === "function_call") names.set(m.call_id, m.name);
      else if (m.type === "function_call_output") result(m.call_id, m.output);
      else if (typeof m.content === "string") { user = m.content.replace(/<profile>.*<\/profile>/s, "").trim(); lastResult = null; }
      else for (const b of m.content ?? []) { if (b.type === "tool_use") names.set(b.id, b.name); if (b.type === "tool_result") result(b.tool_use_id, b.content); }
    }
    const step = script({ user, lastResult, confirmationId });
    const id = `stub_${++n}`;
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);

    if (step.hold && !("text" in step)) await step.hold;
    if (anthropic) {
      send("message_start", { message: { id, type: "message", role: "assistant", model: STUB_MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 50, cache_creation_input_tokens: 0 } } });
      if ("text" in step) {
        send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        for (const [i, w] of step.text.split(/(?<= )/).entries()) { if (i === 1) await step.hold; if (step.pace) await new Promise((ok) => setTimeout(ok, step.pace)); send("content_block_delta", { index: 0, delta: { type: "text_delta", text: w } }); }
      } else {
        send("content_block_start", { index: 0, content_block: { type: "tool_use", id: `toolu_${id}`, name: step.tool, input: {} } });
        send("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(step.input) } });
      }
      send("content_block_stop", { index: 0 });
      send("message_delta", { delta: { stop_reason: "text" in step ? "end_turn" : "tool_use", stop_sequence: null }, usage: { output_tokens: 20 } });
      send("message_stop", {});
    } else {
      let seq = 0;
      const ev = (type: string, data: object) => send(type, { sequence_number: seq++, ...data });
      const base = { id, object: "response", created_at: 0, model: STUB_MODEL, status: "in_progress", output: [] as object[] };
      ev("response.created", { response: base });
      let item: any;
      if ("text" in step) {
        item = { id: `msg_${id}`, type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: step.text, annotations: [] }] };
        ev("response.output_item.added", { output_index: 0, item: { ...item, status: "in_progress", content: [] } });
        ev("response.content_part.added", { output_index: 0, content_index: 0, item_id: item.id, part: { type: "output_text", text: "", annotations: [] } });
        for (const [i, w] of step.text.split(/(?<= )/).entries()) { if (i === 1) await step.hold; if (step.pace) await new Promise((ok) => setTimeout(ok, step.pace)); ev("response.output_text.delta", { output_index: 0, content_index: 0, item_id: item.id, delta: w, logprobs: [] }); }
      } else {
        item = { id: `fc_${id}`, type: "function_call", call_id: `call_${id}`, name: step.tool, arguments: JSON.stringify(step.input), status: "completed" };
        ev("response.output_item.added", { output_index: 0, item: { ...item, arguments: "", status: "in_progress" } });
        ev("response.function_call_arguments.delta", { output_index: 0, item_id: item.id, delta: item.arguments });
      }
      ev("response.output_item.done", { output_index: 0, item });
      ev("response.completed", { response: { ...base, status: "completed", output: [item], usage: { input_tokens: 150, output_tokens: 20, total_tokens: 170, input_tokens_details: { cached_tokens: 50 }, output_tokens_details: { reasoning_tokens: 0 } } } });
    }
    res.end();
  });
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests, heard, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}
