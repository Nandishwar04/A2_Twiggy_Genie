import { describe, expect, it } from "vitest";
import { asksToCancel, isExplicitConfirmation, newAgentState, runTurn, estimateCostUsd, type AgentEvent, type LlmProvider, type ToolCall, type TurnResult } from "../src";

const usage = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 };
/** Plays back fixed model decisions, so the loop and its guards are tested without an LLM. */
function scripted(steps: (string | Omit<ToolCall, "id">[])[]): LlmProvider {
  let i = 0;
  return {
    name: "scripted", model: "scripted",
    addUser: (h, text) => { h.push({ user: text }); },
    addToolResults: (h, r) => { h.push({ results: r.map((x) => x.text) }); },
    async run({ onText }): Promise<TurnResult> {
      const s = steps[i++] ?? "(end)";
      if (typeof s === "string") { onText(s); return { calls: [], stop: "done", usage }; }
      return { calls: s.map((c, n) => ({ ...c, id: `${i}-${n}` })), stop: "tools", usage };
    },
  };
}
const preview = { confirmation_id: "cnf_1", total: 100 };
function host() {
  const calls: string[] = [];
  return { calls, call: async (name: string) => { calls.push(name); return { ok: true, data: name === "preview_order" ? preview : {} }; } };
}
const place = { name: "place_order", input: { confirmation_id: "cnf_1" } };

describe("explicit confirmation", () => {
  it.each(["yes", "Yes, place it", "confirm", "ok confirm", "Go ahead!", "yes please place the order", "looks good", "haan kar do", "Yes, confirm and place the order."])("accepts %j", (m) => expect(isExplicitConfirmation(m)).toBe(true));
  it.each(["Order me a biryani", "place an order for two dosas", "yes but make it two", "don't place it", "no", "what is the total?", "confirm the address first?", "yes and add a coke", "wait", "", "maybe", "is it confirmed"])("rejects %j", (m) => expect(isExplicitConfirmation(m)).toBe(false));
  it.each(["Haan, confirm kar do.", "haan confirm", "Yes, order kar do", "ok kar do"])("accepts Hinglish %j", (m) => expect(isExplicitConfirmation(m)).toBe(true));
  it.each(["Nahi, order place mat karna.", "Confirm mat karo", "haan nahi, order mat karo", "yes nahi", "confirm nahin karna", "Haan, 2 kar do", "haan do plate kar do", "yes two plates", "haan lekin address badal do", "Haan, ek aur", "confirm karne se pehle ruko",
    "confirm मत करो", "yes मत करो", "हाँ, कन्फर्म कर दो"])("rejects Hinglish or Hindi %j", (m) => expect(isExplicitConfirmation(m)).toBe(false));
  it.each([["Order cancel kar do.", true], ["cancel karo, mujhe nahi chahiye", true], ["cancel mat karo", false], ["order cancel nahi karna", false], ["nahi cancel", false], ["cancel मत करो", false]] as const)("reads %j as a request to cancel: %s", (m, yes) => expect(asksToCancel(m)).toBe(yes));
  it("recognises cancellation requests", () => {
    expect(["cancel my order", "I don't want it"].every(asksToCancel)).toBe(true);
    expect(["don't cancel it", "where is my order"].some(asksToCancel)).toBe(false);
  });
});

describe("agent loop", () => {
  const run = (provider: LlmProvider, h: ReturnType<typeof host>, state: ReturnType<typeof newAgentState>, message: string, events: AgentEvent[] = []) =>
    runTurn({ provider, tools: [], host: h, state, message, profile: { diet: "veg" }, onEvent: (e) => events.push(e) });

  it("blocks placing an order in the same turn as its preview, even when the user says to skip confirmation", async () => {
    const h = host(); const events: AgentEvent[] = [];
    await run(scripted([[{ name: "preview_order", input: {} }], [place], "Please confirm"]), h, newAgentState("scripted"), "yes, place the order", events);
    expect(h.calls).toEqual(["preview_order"]);
    expect(events).toContainEqual(expect.objectContaining({ type: "tool_end", name: "place_order", ok: false, blocked: true }));
  });
  it("places it in a later turn, but only after a clear yes", async () => {
    const h = host(); const state = newAgentState("scripted");
    await run(scripted([[{ name: "preview_order", input: {} }], "Shall I?"]), h, state, "order a dosa");
    await run(scripted([[place], "Hm"]), h, state, "how long will it take?");
    expect(h.calls).not.toContain("place_order");
    await run(scripted([[place], "Done"]), h, state, "yes, confirm");
    expect(h.calls).toContain("place_order");
  });
  it("accepts a yes only for the latest preview, and for none once the cart has changed", async () => {
    let n = 0; const placed: unknown[] = [];
    const h = { call: async (name: string, a: Record<string, unknown>) => { if (name === "place_order") placed.push(a.confirmation_id); return { ok: true, data: name === "preview_order" ? { confirmation_id: `cnf_${++n}` } : {} }; } };
    const go = (steps: Parameters<typeof scripted>[0], state: ReturnType<typeof newAgentState>, message: string) => run(scripted(steps), h as never, state, message);
    const placing = (id: string) => [{ name: "place_order", input: { confirmation_id: id } }];
    const state = newAgentState("scripted");
    await go([[{ name: "preview_order", input: {} }], "One?"], state, "a dosa");
    await go([[{ name: "add_to_cart", input: {} }], [{ name: "preview_order", input: {} }], "Two?"], state, "make it two");
    await go([placing("cnf_1"), "Hm"], state, "yes");
    expect(placed).toEqual([]);
    await go([placing("cnf_2"), "Done"], state, "yes");
    expect(placed).toEqual(["cnf_2"]);
    await go([[{ name: "preview_order", input: {} }], "Again?"], state, "same again");
    await go([[{ name: "add_to_cart", input: {} }], "Added."], state, "add a coke");
    await go([placing("cnf_3"), "Hm"], state, "yes");
    expect(placed).toEqual(["cnf_2"]);
  });
  it("still accepts a yes after a question that changed nothing", async () => {
    const h = host(); const state = newAgentState("scripted");
    await run(scripted([[{ name: "preview_order", input: {} }], "Shall I?"]), h, state, "order a dosa");
    await run(scripted([[{ name: "view_cart", input: {} }], "One dosa."]), h, state, "what is in it?");
    await run(scripted([[place], "Done"]), h, state, "yes");
    expect(h.calls).toContain("place_order");
  });
  it("adds the full order to the reply itself, whatever the model said, but not once the cart has moved on", async () => {
    const h = { call: async (name: string) => ({ ok: true, data: name === "preview_order" ? { confirmation_id: "cnf_1", confirmation_text: "THE FULL ORDER" } : {} }) };
    const events: AgentEvent[] = [];
    const previewing = [{ name: "preview_order", input: {} }];
    const r = await run(scripted([previewing, "Your total is ₹5. Shall I?"]), h as never, newAgentState("scripted"), "a dosa", events);
    expect(r.text).toBe("Your total is ₹5. Shall I?\n\nTHE FULL ORDER");
    expect(events.filter((e) => e.type === "text").map((e) => (e as { delta: string }).delta).join("")).toBe(r.text);
    expect((await run(scripted([previewing, ""]), h as never, newAgentState("scripted"), "a dosa")).text).toContain("THE FULL ORDER");
    expect((await run(scripted([previewing, [{ name: "add_to_cart", input: {} }], "Added."]), h as never, newAgentState("scripted"), "a dosa")).text).toBe("Added.");
  });
  it("blocks an unrequested cancellation", async () => {
    const h = host();
    await run(scripted([[{ name: "cancel_order", input: { order_id: "x" } }], "ok"]), h, newAgentState("scripted"), "where is my order?");
    expect(h.calls).toEqual([]);
  });
  it("does not execute malformed calls, stops runaway loops, and survives a tool that throws", async () => {
    const h = host();
    await run(scripted([[{ name: "view_cart", input: {}, malformed: true }], "ok"]), h, newAgentState("scripted"), "cart");
    expect(h.calls).toEqual([]);
    const s = await run(scripted(Array(50).fill([{ name: "view_cart", input: {} }])), h, newAgentState("scripted"), "cart");
    expect(s.toolCalls).toBe(12);
    const bad = { calls: [], call: async () => { throw new Error("down"); } };
    expect((await run(scripted([[{ name: "view_cart", input: {} }], "sorry"]), bad as never, newAgentState("scripted"), "cart")).text).toBe("sorry");
  });
  it("only appends to history and sends the profile once", async () => {
    const state = newAgentState("scripted");
    await run(scripted(["hi"]), host(), state, "hello");
    const before = JSON.stringify(state.history);
    await run(scripted(["hi"]), host(), state, "again");
    expect(JSON.stringify(state.history).startsWith(before.slice(0, -1))).toBe(true);
    expect(state.history.at(-1)).toEqual({ user: "again" });
  });
});

it("reports an unknown price as unknown, not zero", () => {
  expect(estimateCostUsd("mystery", usage, {})).toBeNull();
  expect(estimateCostUsd("claude-opus-5-5", { input: 1e6, output: 0, cacheRead: 0, cacheWrite: 0 }, {})).toBe(4);
});

describe("Stop", () => {
  type Steps = (string | Omit<ToolCall, "id">[])[];
  const results = (state: ReturnType<typeof newAgentState>) => (state.history as { results?: string[] }[]).flatMap((h) => h.results ?? []).map((r) => JSON.parse(r));
  /** Presses Stop while the given tool is running, which then finishes as it would have. */
  const stopDuring = async (tool: string, steps: Steps, state = newAgentState("scripted"), message = "a dosa", outcome: "ok" | "lost" = "ok") => {
    const ctl = new AbortController(); const calls: string[] = []; const events: AgentEvent[] = []; const signals = new Map<string, AbortSignal | undefined>();
    const h = {
      call: async (name: string, _a: unknown, signal?: AbortSignal) => {
        calls.push(name); signals.set(name, signal);
        if (name === tool) { ctl.abort(); if (outcome === "lost") throw new Error("socket closed"); signal?.throwIfAborted(); }
        return { ok: true, data: name === "preview_order" ? { ...preview, confirmation_text: "FULL" } : {} };
      },
    };
    const r = await runTurn({ provider: scripted(steps), tools: [], host: h, state, message, profile: {}, signal: ctl.signal, onEvent: (e) => events.push(e) });
    return { r, calls, events, state, signals, said: events.flatMap((e) => (e.type === "stopped" ? [e.message] : [])) };
  };
  const call = (name: string, input = {}) => ({ name, input });

  it("lets a started change finish, runs nothing after it, and says what happened", async () => {
    const { r, calls, events, state, signals, said } = await stopDuring("add_to_cart", [[call("add_to_cart"), call("preview_order")], [call("view_cart")], "never said"]);
    expect(calls).toEqual(["add_to_cart"]);
    expect(signals.get("add_to_cart")).toBeUndefined();
    expect(r).toMatchObject({ stopped: true, text: "" });
    expect(events).toContainEqual(expect.objectContaining({ type: "tool_end", name: "add_to_cart", ok: true }));
    expect(said).toEqual([expect.stringMatching(/cart had already been changed/)]);
    // Both calls are answered in the history, so the next request to the model is valid.
    expect(results(state)).toEqual([expect.objectContaining({ result: {} }), expect.objectContaining({ error: expect.objectContaining({ code: "CANCELLED" }) })]);
  });
  it("cuts a search short", async () => {
    const { calls, signals, said } = await stopDuring("search_restaurants", [[call("search_restaurants"), call("add_to_cart")], "x"]);
    expect(calls).toEqual(["search_restaurants"]);
    expect(signals.get("search_restaurants")).toBeInstanceOf(AbortSignal);
    expect(said).toEqual([expect.stringMatching(/Nothing was ordered and your cart was not changed/)]);
  });
  it("never reports a placed order as stopped, nor an unknown one as either", async () => {
    const ready = () => ({ ...newAgentState("scripted"), presented: ["cnf_1"] });
    const placed = await stopDuring("place_order", [[place], "Done"], ready(), "yes, confirm");
    expect(placed.said).toEqual([expect.stringMatching(/order had already been placed/)]);
    expect(placed.state.presented).toEqual([]);
    const lost = await stopDuring("place_order", [[place], "Done"], ready(), "yes, confirm", "lost");
    expect(lost.said).toEqual([expect.stringMatching(/could not confirm whether your order was placed/)]);
    expect(lost.calls).toEqual(["place_order"]);
  });
  it("does not accept a later yes for a preview whose full text was never shown", async () => {
    const { state, events } = await stopDuring("preview_order", [[call("preview_order")], "Shall I?"]);
    expect(state.presented).toEqual([]);
    expect(JSON.stringify(events.filter((e) => e.type === "text"))).not.toContain("FULL");
    const h = host();
    await runTurn({ provider: scripted([[place], "Hm"]), tools: [], host: h, state, message: "yes", profile: {} });
    expect(h.calls).toEqual([]);
  });
  it("tells the model once that it was interrupted", async () => {
    const { state } = await stopDuring("add_to_cart", [[call("add_to_cart")], "x"]);
    const next = (message: string) => runTurn({ provider: scripted(["hi"]), tools: [], host: host(), state, message, profile: {} });
    await next("hello"); expect(state.history.at(-1)).toEqual({ user: expect.stringMatching(/^<note>.*interrupted.*<\/note>\n\nhello$/s) });
    await next("again"); expect(state.history.at(-1)).toEqual({ user: "again" });
  });
  it("obeys a Stop that only the server knows about, and one that came before the model was asked", async () => {
    const h = host();
    const r = await runTurn({ provider: scripted([[call("add_to_cart")], "x"]), tools: [], host: h, state: newAgentState("scripted"), message: "a dosa", profile: {}, stopRequested: async () => true });
    expect([r.stopped, h.calls]).toEqual([true, []]);
  });
  it("keeps a reply that had already finished", async () => {
    const ctl = new AbortController();
    const p = scripted(["All done"]); const run = p.run.bind(p);
    p.run = async (a) => { const t = await run(a); ctl.abort(); return t; };
    expect(await runTurn({ provider: p, tools: [], host: host(), state: newAgentState("scripted"), message: "hi", profile: {}, signal: ctl.signal })).toMatchObject({ stopped: false, text: "All done" });
  });
});
