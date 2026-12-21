import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STUB_MODEL, dosaScript, startLlmStub } from "../../../test/llm-stub";
import { startStack, type Stack } from "../../../test/stack";
import { AnthropicProvider, OpenAiProvider, TwiggyMcp, accountProblem, isOfficialEndpoint, isRateLimited, isTransient, redactSecrets, newAgentState, providerFromEnv, runTurn, type LlmProvider, type ModelResponse } from "../src";

let s: Stack;
let stub: Awaited<ReturnType<typeof startLlmStub>>;
beforeAll(async () => { [s, stub] = await Promise.all([startStack("providers"), startLlmStub(dosaScript)]); });
afterAll(async () => { await stub.close(); await s.close(); });

describe.each<[string, (url?: string) => LlmProvider]>([
  ["anthropic", (url = stub.url) => new AnthropicProvider(undefined, new Anthropic({ apiKey: "stub", baseURL: url }))],
  ["openai", (url = stub.url) => new OpenAiProvider(undefined, new OpenAI({ apiKey: "stub", baseURL: url }))],
])("%s adapter, through the real SDK, agent loop and MCP server", (_n, make) => {
  it("searches, previews, waits, changes quantity, then orders once confirmed", async () => {
    const mcp = await TwiggyMcp.connect(s.mcpUrl, (await s.user({ budget: 500 })).token);
    const provider = make();
    const tools = await mcp.tools();
    const state = newAgentState("x");
    const names: string[] = [];
    const say = (message: string) => runTurn({ provider, tools, host: mcp, state, message, profile: { diet: "nonveg" }, onEvent: (e) => { if (e.type === "tool_end") names.push(`${e.name}:${e.ok}`); } });

    const first = await say("Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.");
    expect(names).toEqual(["search_restaurants:true", "add_to_cart:true", "preview_order:true"]);
    expect(first.text).toMatch(/Shall I place it\?\n\nYour order from .+:\n- 1 x .+ at ₹219 each = ₹219\n\nItems: ₹219\. Delivery: free\. Total: ₹219\.\n.+\n\nReply "yes" to place this order, or say what to change\.$/);
    expect(first.usage).toEqual({ input: 400, cacheRead: 200, cacheWrite: 0, output: 80 });
    expect((await mcp.call("track_order", {})).error?.code).toBe("NOT_FOUND");

    const second = await say("Make it two");
    expect(second.previews[0]!.items[0]!.quantity).toBe(2);
    await say("yes, confirm");
    expect(names.at(-1)).toBe("place_order:true");
    expect(((await mcp.call("track_order", {})).data as any).total).toBe(second.previews[0]!.total);
    // History must survive being stored as JSON between turns.
    const revived = JSON.parse(JSON.stringify(state));
    const r = await runTurn({ provider, tools, host: mcp, state: revived, message: "where is it", profile: { diet: "nonveg" } });
    expect(r.text).toMatch(/PLACED/);
    await mcp.close();
  });
  it("records the response id and model the service reported, and a reply cut off by Stop as cancelled", async () => {
    const slow = await startLlmStub(() => ({ text: "One two three", hold: new Promise(() => {}) }));
    const run = async (url: string, onText?: (ctl: AbortController) => void) => {
      const seen: ModelResponse[] = []; const ctl = new AbortController(); const provider = make(url);
      const r = await runTurn({ provider, tools: [], host: { call: async () => ({ ok: true, data: { status: "x" } }) }, state: newAgentState("x"), message: "where is it", profile: {}, signal: ctl.signal, onResponse: (x) => seen.push(x), onEvent: (e) => { if (e.type === "text") onText?.(ctl); } });
      return { r, seen, provider };
    };
    try {
      const { seen, provider } = await run(stub.url);
      expect(seen).toHaveLength(2);
      expect(seen[0]).toEqual({ provider: provider.name, endpoint: new URL(stub.url).host, response_id: expect.stringMatching(/^stub_/), model: STUB_MODEL, requested_model: provider.model, status: "completed", at: expect.any(String) });
      const cut = await run(slow.url, (ctl) => ctl.abort());
      expect(cut.r).toMatchObject({ stopped: true, text: "One " });
      expect(cut.seen).toEqual([expect.objectContaining({ response_id: "stub_1", model: STUB_MODEL, status: "cancelled" })]);
    } finally { await slow.close(); }
  });
});

it("sends each provider a valid-looking request", () => {
  const a = stub.requests.find((r) => r.path === "/v1/messages")!.body;
  expect(a).toMatchObject({ model: "claude-opus-5-5", stream: true, thinking: { type: "adaptive" } });
  expect(a.tools).toHaveLength(8);
  const o = stub.requests.find((r) => r.path === "/responses")!.body;
  expect(o).toMatchObject({ model: "gpt-6.1-terra", store: false, stream: true, reasoning: { effort: "low" } });
  expect(o.tools).toHaveLength(8);
  expect(JSON.stringify(stub.requests)).not.toContain("parsed_arguments");
});

it("chooses a provider from the environment", () => {
  expect(providerFromEnv({})).toBeNull();
  expect(providerFromEnv({ LLM_PROVIDER: "openai" })).toBeNull();
});

it("tells account problems apart from passing failures", () => {
  const p = { name: "openai", model: "m" } as const;
  // The shape the OpenAI SDK really gives an empty balance: no HTTP status.
  expect(accountProblem({ type: "insufficient_quota", code: "credit_balance_exhausted", message: "You have no credits remaining." }, p)).toMatch(/no credits/);
  expect(accountProblem({ status: 401 }, p)).toMatch(/key was rejected/);
  expect(accountProblem({ status: 404 }, p)).toMatch(/"m" is not available/);
  expect([{ status: 429 }, { status: 500 }, new Error("socket hang up"), undefined].map((e) => accountProblem(e, p))).toEqual([null, null, null, null]);
});

describe("failures inside a stream", () => {
  /** Sends the given OpenAI stream events and nothing else. */
  const reply = async (events: object[], status = 200) => {
    const server = createServer((_q, r) => { r.writeHead(status, { "content-type": status === 200 ? "text/event-stream" : "application/json" }); r.end(status === 200 ? events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join("") : JSON.stringify(events[0])); });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const p = new OpenAiProvider(undefined, new OpenAI({ apiKey: "sk-secret-value", maxRetries: 0, baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }));
    const history: unknown[] = [];
    try { return { result: await p.run({ system: "", tools: [], history, onText: () => {} }), history }; } catch (error) { return { error, history }; } finally { server.close(); }
  };
  const base = { id: "resp_1", object: "response", created_at: 0, model: "gpt-6.1-terra-x", output: [] };

  it("turns a failed response into an error instead of an empty reply", async () => {
    const { error, history } = await reply([
      { type: "response.created", sequence_number: 0, response: { ...base, status: "in_progress" } },
      { type: "response.failed", sequence_number: 1, response: { ...base, status: "failed", error: { code: "server_error", message: "boom" } } },
    ]);
    expect(error).toBeInstanceOf(Error);
    expect(isTransient(error)).toBe(true);
    expect(history).toEqual([]);
  });
  it("counts cache reads and writes separately and records who answered", async () => {
    const { result } = await reply([
      { type: "response.created", sequence_number: 0, response: { ...base, status: "in_progress" } },
      { type: "response.completed", sequence_number: 1, response: { ...base, status: "completed", usage: { input_tokens: 1000, output_tokens: 10, total_tokens: 1010, input_tokens_details: { cached_tokens: 300, cache_write_tokens: 500 }, output_tokens_details: { reasoning_tokens: 0 } } } },
    ]);
    expect(result).toMatchObject({ usage: { input: 200, cacheRead: 300, cacheWrite: 500, output: 10 }, served: { id: "resp_1", model: "gpt-6.1-terra-x" } });
  });
  it("separates outages, which say nothing about the agent, from our own mistakes", async () => {
    const http = async (status: number, body: object) => (await reply([{ error: body }], status)).error;
    expect(isTransient(await http(503, { message: "x" }))).toBe(true);
    expect(isTransient(await http(400, { message: "x", code: "invalid_request" }))).toBe(false);
    const limited = await http(429, { message: "slow down", code: "rate_limit_exceeded" });
    expect([isTransient(limited), isRateLimited(limited), isRateLimited({ code: "rate_limit_exceeded" })]).toEqual([true, true, true]);
    expect(isTransient(new TypeError("bug"))).toBe(false);
  });
});

it("removes keys from provider messages", () => {
  const text = redactSecrets("Incorrect API key provided: sk-proj-ab***********xyz9. Header Authorization: Bearer abc.def-ghi");
  expect(text).not.toMatch(/ab\*|xyz9|abc\.def/);
  expect(redactSecrets("sk-ant-api03-AAAA_bbb")).toBe("[key removed]");
});

it("recognises only the providers' own APIs as real", () => {
  const at = (baseURL?: string) => isOfficialEndpoint(new OpenAiProvider(undefined, new OpenAI({ apiKey: "x", baseURL })));
  expect(at("https://api.openai.com/v1")).toBe(true);
  expect(isOfficialEndpoint(new AnthropicProvider(undefined, new Anthropic({ apiKey: "x", baseURL: "https://api.anthropic.com" })))).toBe(true);
  expect([at("http://127.0.0.1:4555"), at("https://api.openai.com.evil.example/v1"), isOfficialEndpoint({ name: "scripted", model: "x" } as LlmProvider)]).toEqual([false, false, false]);
});
