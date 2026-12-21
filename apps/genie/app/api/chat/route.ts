import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { AppError, type UserView } from "@twiggy/shared";
import { accountProblem, isRateLimited, redactSecrets, TwiggyMcp, estimateCostUsd, newAgentState, providerFromEnv, runTurn, type AgentState, type ModelResponse } from "@twiggy/agent";
import { MCP_URL, commerce, handler, readJson, requireToken } from "@/lib/server";
import { applyEvent, questionFor, replyFor, type StreamEvent } from "@/lib/types";
import { runningTurns } from "@/lib/running";

export const maxDuration = 120;

/** Longer than a turn's lease, so that a crashed server cannot block the conversation for good. */
const WAIT_MS = 20_000;
const BEAT_MS = 2_000;
const CHANGES = new Set(["add_to_cart", "place_order", "cancel_order"]);

interface Started { conversation_id: string; agent: AgentState | null; stop_requested: boolean; interrupted: boolean }

/** Starts the turn as soon as the previous one has been stored, so that messages are answered in order. Waits even if the browser has gone, so that the message is kept. */
async function start(token: string, body: object): Promise<Started> {
  for (const deadline = Date.now() + WAIT_MS; ; await sleep(200)) {
    try { return await commerce<Started>("POST", "/api/turns", token, body); } catch (e) {
      if (!(e instanceof AppError && e.details?.reason === "TURN_RUNNING") || Date.now() > deadline) throw e;
    }
  }
}

/** Runs one agent turn and streams it as newline-delimited JSON. */
export const POST = handler(async (req) => {
  const body = await readJson(req);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 2000) throw new AppError("VALIDATION_ERROR", "Messages must be between 1 and 2,000 characters");
  const turn = typeof body.turn_id === "string" ? body.turn_id : randomUUID();
  const token = await requireToken();
  const provider = providerFromEnv();
  if (!provider) throw new AppError("UPSTREAM_ERROR", "Chat needs an LLM key. Set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env and restart. Browsing, cart and checkout work without it.");

  const { user } = await commerce<{ user: UserView }>("GET", "/api/auth/me", token);
  const conv = await start(token, { turn_id: turn, message: questionFor(turn, message), ...(typeof body.conversation_id === "string" ? { conversation_id: body.conversation_id } : {}) });
  // Histories are provider-specific, so switching provider or model starts the model's memory afresh.
  const key = `${provider.name}:${provider.model}`;
  const state = conv.agent?.provider === key ? conv.agent : newAgentState(key);
  if (conv.interrupted) state.interrupted = true;
  let reply = replyFor(turn);
  const responses: ModelResponse[] = [];

  const encoder = new TextEncoder();
  const abort = new AbortController();
  const stop = () => abort.abort();
  if (conv.stop_requested || req.signal.aborted) stop();
  req.signal.addEventListener("abort", stop);
  runningTurns.set(turn, stop);
  /** Keeps the turn's place in the conversation, and notices a Stop that arrived at another server. */
  const beat = async () => {
    const r = await commerce<{ stop: boolean }>("POST", `/api/turns/${turn}/beat`, token).catch(() => null);
    if (r?.stop) stop();
    return abort.signal.aborted;
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: StreamEvent) => {
        reply = applyEvent(reply, e);
        try { controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`)); } catch { /* the browser went away */ }
      };
      const started = Date.now();
      const beating = setInterval(() => void beat(), BEAT_MS);
      let mcp: TwiggyMcp | undefined;
      // Kept so that a turn that fails half-way does not leave a broken history behind.
      const checkpoint = JSON.stringify(state);
      let agent: AgentState = state;
      let end: Extract<StreamEvent, { type: "done" }> = { type: "done", status: "FAILED" };
      try {
        mcp = await TwiggyMcp.connect(MCP_URL, token);
        const s = await runTurn({
          provider, tools: await mcp.tools(), host: mcp, state, message, onEvent: send, signal: abort.signal, stopRequested: beat, onResponse: (r) => responses.push(r),
          profile: { name: user.name, diet: user.diet, allergens: user.allergens, default_budget: user.budget, city: user.city, address: user.address },
        });
        const { input, output, cacheRead, cacheWrite } = s.usage;
        end = {
          type: "done", status: s.stopped ? "CANCELLED" : "COMPLETED",
          stats: { toolCalls: s.toolCalls, tokens: input + output + cacheRead + cacheWrite, costUsd: estimateCostUsd(provider.model, s.usage), ms: Date.now() - started },
        };
      } catch (e) {
        // The model's memory goes back, but the cart and orders do not, so it is told to look again.
        agent = { ...(JSON.parse(checkpoint) as AgentState), interrupted: true };
        const done = reply.parts.flatMap((p) => (p.kind === "tool" && p.tool.status === "ok" ? [p.tool.name] : []));
        const unsure = reply.parts.some((p) => p.kind === "tool" && p.tool.error?.code === "UPSTREAM_ERROR" && CHANGES.has(p.tool.name));
        if (unsure || done.some((n) => CHANGES.has(n))) agent.presented = [];
        // Both SDKs put the HTTP status on their errors. Log the message only: error objects can carry request headers.
        const status = (e as { status?: number }).status;
        const problem = accountProblem(e, provider);
        console.error("chat turn failed:", status ?? "", redactSecrets(String((e as Error).message)));
        send({
          type: "error",
          message: (done.includes("place_order") ? "Your order was placed. " : "") + (problem ? `${problem} Browsing and checkout still work.`
            : isRateLimited(e) ? "The assistant is over its usage limit. Try again in a minute."
            : "I lost my connection part-way through. Check your cart and orders before you try again."),
        });
      } finally {
        clearInterval(beating);
        req.signal.removeEventListener("abort", stop);
        await mcp?.close().catch(() => {});
        // Stored before the browser is told that the turn is over, so its next message always finds this one.
        for (let tries = 1; ; tries++) {
          try { await commerce("POST", `/api/turns/${turn}/finish`, token, { status: end.status, message: reply, agent, responses }); break; } catch (e) {
            if (tries < 3) { await sleep(300 * tries); continue; }
            console.error("chat turn not stored:", (e as Error).message);
            send({ type: "error", message: "This reply could not be saved, so it may be missing when you reload." });
            break;
          }
        }
        runningTurns.delete(turn);
        send(end);
        try { controller.close(); } catch { /* already closed */ }
      }
    },
    // Leaving the page counts as Stop.
    cancel: stop,
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-conversation-id": conv.conversation_id, "x-accel-buffering": "no" } });
});
