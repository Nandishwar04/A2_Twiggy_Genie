import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUserLock } from "../src/context";
import { startStack, type Stack } from "../../../test/stack";

let s: Stack;
type User = Awaited<ReturnType<Stack["user"]>>;
beforeAll(async () => { s = await startStack("turns"); });
afterAll(() => s?.close());

const ask = (turn: string, text = "hi") => ({ id: `q-${turn}`, turn, role: "user", parts: [{ kind: "text", text }] });
const answer = (turn: string) => ({ id: `a-${turn}`, turn, role: "assistant", parts: [] });
const start = (u: User, turn: string, conversation_id?: string) => u.post("/api/turns", { turn_id: turn, message: ask(turn), ...(conversation_id ? { conversation_id } : {}) });
const finish = (u: User, turn: string, agent: object = { memory: turn }, extra: object = {}) => u.post(`/api/turns/${turn}/finish`, { status: "COMPLETED", message: answer(turn), agent, responses: [], ...extra });
const latest = async (u: User) => (await u.get("/api/conversations/latest")).body.conversation;
const ids = (c: any) => c.state.messages.map((m: any) => m.id);
const abandon = (turn: string) => s.prisma.turn.update({ where: { id: turn }, data: { leaseExpiresAt: new Date(0) } });

describe("turns", () => {
  it("runs one at a time and keeps every message in order", async () => {
    const u = await s.user(); const [a, b] = [randomUUID(), randomUUID()];
    const first = await start(u, a);
    expect(first).toMatchObject({ status: 201, body: { agent: null, stop_requested: false, interrupted: false } });
    expect(await latest(u)).toMatchObject({ running_turn: a });
    expect((await start(u, b)).body.error).toMatchObject({ code: "CONFLICT", details: { reason: "TURN_RUNNING" } });
    expect((await finish(u, a)).status).toBe(200);
    expect((await start(u, b)).body).toMatchObject({ conversation_id: first.body.conversation_id, agent: { memory: a } });
    await finish(u, b);
    const c = await latest(u);
    expect(ids(c)).toEqual([`q-${a}`, `a-${a}`, `q-${b}`, `a-${b}`]);
    expect(c).toMatchObject({ running_turn: null, state: { agent: { memory: b } } });
  });
  it("lets exactly one of several simultaneous messages start, also in a brand new conversation", async () => {
    const u = await s.user(); const all = Array.from({ length: 6 }, () => randomUUID());
    const r = await Promise.all(all.map((t) => start(u, t)));
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await s.prisma.conversation.count({ where: { user: { id: (await u.get("/api/auth/me")).body.user.id } } })).toBe(1);
  });
  it("keeps the words of a turn that was thought dead, without letting it undo the newer one", async () => {
    const u = await s.user(); const [a, b] = [randomUUID(), randomUUID()];
    await start(u, a); await finish(u, a);
    const slow = randomUUID();
    await start(u, slow); await abandon(slow);
    expect((await latest(u)).running_turn).toBeNull();
    expect((await start(u, b)).body.interrupted).toBe(true);
    expect((await u.post(`/api/turns/${slow}/beat`)).body).toEqual({ stop: true });
    await finish(u, b);
    await finish(u, slow, { memory: "old" });
    const c = await latest(u);
    expect(ids(c)).toEqual([`q-${a}`, `a-${a}`, `q-${slow}`, `a-${slow}`, `q-${b}`, `a-${b}`]);
    expect(c.state.agent).toEqual({ memory: b, interrupted: true });
  });
  it("stores a repeated finish once and refuses a repeated message", async () => {
    const u = await s.user(); const a = randomUUID();
    await start(u, a);
    expect((await start(u, a)).body.error.message).toMatch(/already sent/);
    await Promise.all([finish(u, a), finish(u, a)]);
    expect(ids(await latest(u))).toEqual([`q-${a}`, `a-${a}`]);
  });
  it("passes Stop on, whether it comes during the turn or before it", async () => {
    const u = await s.user(); const [a, b] = [randomUUID(), randomUUID()];
    await start(u, a);
    expect((await u.post(`/api/turns/${a}/beat`)).body).toEqual({ stop: false });
    expect((await u.post(`/api/turns/${a}/stop`)).body).toEqual({ status: "RUNNING", finished: false });
    expect((await u.post(`/api/turns/${a}/beat`)).body).toEqual({ stop: true });
    await finish(u, a, {}, { status: "CANCELLED" });
    expect((await u.post(`/api/turns/${a}/stop`)).body).toEqual({ status: "CANCELLED", finished: true });
    await u.post(`/api/turns/${b}/stop`);
    expect((await start(u, b)).body).toMatchObject({ stop_requested: true });
    await Promise.all(Array.from({ length: 25 }, async () => {
      const t = randomUUID(); const v = await s.user();
      const [r, stopped] = await Promise.all([start(v, t), v.post(`/api/turns/${t}/stop`)]);
      expect([r.status, stopped.status]).toEqual([201, 200]);
      expect((await v.post(`/api/turns/${t}/beat`)).body).toEqual({ stop: true });
    }));
  });
  it("accepts Stop while an order is holding the user's lock", async () => {
    const u = await s.user(); const a = randomUUID(); await start(u, a);
    const { id } = (await u.get("/api/auth/me")).body.user;
    let release!: () => void;
    const held = new Promise<void>((ok) => { release = ok; });
    let locked!: () => void; const ready = new Promise<void>((ok) => { locked = ok; });
    const order = withUserLock(s.ctx, id, async () => { locked(); await held; });
    await ready;
    try { expect((await u.post(`/api/turns/${a}/stop`)).status).toBe(200); } finally { release(); await order; }
  });
  it("records what the service said about itself, and hides turns from other users", async () => {
    const u = await s.user(); const other = await s.user(); const a = randomUUID();
    const { conversation_id } = (await start(u, a)).body;
    const response = { provider: "openai", endpoint: "127.0.0.1:1", response_id: "resp_1", model: "served", requested_model: "asked", status: "cancelled", at: "2026-12-21T10:00:00.000Z" };
    for (const path of ["beat", "stop"]) expect((await other.post(`/api/turns/${a}/${path}`)).status).toBe(404);
    expect((await finish(other, a)).status).toBe(404);
    expect((await start(other, randomUUID(), conversation_id)).status).toBe(404);
    expect((await finish(u, a, {}, { responses: [{ ...response, api_key: "x" }] })).status).toBe(400);
    expect((await finish(u, a, {}, { responses: [response] })).status).toBe(200);
    expect(await s.prisma.modelResponse.findMany({ where: { turnId: a } })).toEqual([expect.objectContaining({
      conversationId: conversation_id, provider: "openai", endpoint: "127.0.0.1:1", responseId: "resp_1", model: "served", requestedModel: "asked", status: "cancelled", at: new Date(response.at),
    })]);
  });
});
