/**
 * Loaded into the Genie process with --import, before anything else. It wraps `fetch`, so that the real OpenAI SDK
 * still talks to the real endpoint, but no request leaves without a reservation. It fails closed: if the ledger
 * cannot be reached, nothing is sent. It never reads headers it is given, nor passes on any text of the conversation.
 */
const { LIVE_GATE_LEDGER: ledger, LIVE_GATE_UPSTREAM: upstream, LIVE_GATE_MAX_OUTPUT: maxOutput } = process.env;
const send = globalThis.fetch;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

const tell = async (path, body) => {
  const r = await send(`${ledger}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`ledger answered ${r.status}`);
  return r.json();
};
// The SDK repeats failed requests by itself. This header tells it not to: a repeat may be paid for twice.
const refuse = (status, code, message) => new Response(JSON.stringify({ error: { code, type: code, message } }), { status, headers: { "content-type": "application/json", "x-should-retry": "false" } });

/** Follows a copy of the event stream for the facts it needs. */
async function watch(body, seen) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    seen.first_byte_ms ??= Date.now() - seen.started;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:") || !/"type":\s*"response\.(created|completed|incomplete|failed)"/.test(line)) continue;
      const { type, response: r } = JSON.parse(line.slice(5));
      seen.response_id = r?.id ?? seen.response_id;
      seen.model = r?.model ?? seen.model;
      if (type === "response.created") continue;
      seen.status = type === "response.completed" ? "completed" : type === "response.incomplete" ? "truncated" : "failed";
      const u = r?.usage;
      if (u && Number.isFinite(u.input_tokens) && Number.isFinite(u.output_tokens)) {
        const cacheRead = u.input_tokens_details?.cached_tokens ?? 0;
        const cacheWrite = u.input_tokens_details?.cache_write_tokens ?? 0;
        seen.usage = { input: u.input_tokens - cacheRead - cacheWrite, cacheRead, cacheWrite, output: u.output_tokens };
      }
    }
  }
}

async function metered(url, init) {
  let request;
  try { request = JSON.parse(init.body); } catch { return refuse(400, "live_gate", "The live gate cannot read this request."); }
  request.max_output_tokens = Math.min(request.max_output_tokens ?? Infinity, Number(maxOutput));
  const body = JSON.stringify(request);
  let slot;
  try { slot = await tell("/reserve", { model: String(request.model), bytes: Buffer.byteLength(body), maxOutput: request.max_output_tokens, host: url.host }); } catch { return refuse(400, "live_gate", "The spending ledger cannot be reached."); }
  if (!slot.ok) return refuse(400, "live_budget", slot.reason);

  const seen = { started: Date.now(), status: "failed", http_status: null, response_id: null, model: null, request_id: null, usage: null, first_byte_ms: null };
  // If this never arrives, the reservation simply stays charged.
  const settle = () => { const { started, ...o } = seen; return tell("/settle", { n: slot.n, outcome: { ...o, latency_ms: Date.now() - started } }).catch(() => {}); };
  let r;
  try { r = await send(url, { ...init, body, redirect: "error" }); } catch (e) {
    const stopped = init.signal?.aborted;
    seen.status = stopped ? "cancelled" : "failed";
    await settle();
    if (stopped) throw e;
    return refuse(502, "live_gate", "The provider could not be reached.");
  }
  seen.http_status = r.status;
  seen.request_id = r.headers.get("x-request-id");
  if (!r.ok || !r.body) {
    const text = await r.text().catch(() => "");
    await settle();
    const headers = new Headers({ "content-type": r.headers.get("content-type") ?? "application/json", "x-should-retry": "false" });
    return new Response(text, { status: r.ok ? 502 : r.status, headers });
  }
  const [forGenie, forUs] = r.body.tee();
  void watch(forUs, seen).catch(() => { if (!seen.usage) seen.status = init.signal?.aborted ? "cancelled" : "failed"; }).then(() => {
    if (!seen.usage && seen.status === "failed" && init.signal?.aborted) seen.status = "cancelled";
    return settle();
  });
  return new Response(forGenie, { status: r.status, headers: r.headers });
}

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.origin === upstream && !(LOOPBACK.has(url.hostname) && !url.pathname.endsWith("/responses"))) {
    if (init.method?.toUpperCase() === "POST" && url.pathname.endsWith("/responses") && typeof init.body === "string") return metered(url, init);
    throw new Error("The live gate only lets model requests through.");
  }
  if (LOOPBACK.has(url.hostname)) return send(input, init);
  throw new Error(`The live gate does not allow requests to ${url.hostname}.`);
};
