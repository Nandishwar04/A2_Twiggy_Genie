import { z } from "zod";
import type { Prisma } from "@twiggy/database";
import { AppError } from "@twiggy/shared";
import { withUserLock, type Ctx, type Tx } from "./context";

/**
 * A turn is one user message and Genie's reply. Only one runs per conversation at a time, and a
 * finished turn adds its messages to the conversation instead of replacing it, so that a late save
 * cannot undo another one. Leases use the real clock: they measure whether a server is still alive.
 */
const LEASE_MS = 15_000;
const lease = () => new Date(Date.now() + LEASE_MS);

const message = z.looseObject({ id: z.string().min(1).max(100) });
type Message = z.infer<typeof message>;
interface State { messages?: Message[]; agent?: Record<string, unknown>; [k: string]: unknown }

const startBody = z.strictObject({ turn_id: z.uuid(), conversation_id: z.uuid().optional(), message });
const finishBody = z.strictObject({
  status: z.enum(["COMPLETED", "CANCELLED", "FAILED"]), message, agent: z.record(z.string(), z.unknown()),
  responses: z.array(z.strictObject({
    provider: z.string().max(40), endpoint: z.string().max(200), response_id: z.string().max(200).nullable(), model: z.string().max(200).nullable(),
    requested_model: z.string().max(200), status: z.enum(["completed", "truncated", "cancelled", "failed"]), at: z.iso.datetime(),
  })).max(100),
});

/** Reads a conversation and holds it until the transaction ends. */
async function lockConversation(tx: Tx, userId: string, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Conversation" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
  const c = await tx.conversation.findFirst({ where: { id, userId } });
  if (!c) throw new AppError("NOT_FOUND", "Conversation not found");
  return { ...c, state: (c.state ?? {}) as State };
}
const save = (tx: Tx, id: string, state: State) =>
  tx.conversation.update({ where: { id }, data: { state: state as Prisma.InputJsonValue, version: { increment: 1 } } });

/** Without a conversation id it continues the latest conversation, or starts the first one. */
export async function startTurn(ctx: Ctx, userId: string, input: unknown) {
  const b = startBody.parse(input);
  return withUserLock(ctx, userId, async (tx) => {
    // Stop may have arrived first. Any other reuse of an id is the same message sent twice.
    const early = await tx.turn.findUnique({ where: { id: b.turn_id } });
    if (early && (early.userId !== userId || early.conversationId)) throw new AppError("CONFLICT", "This message was already sent");
    const id = b.conversation_id ?? (await tx.conversation.findFirst({ where: { userId }, orderBy: { updatedAt: "desc" }, select: { id: true } }))?.id
      ?? (await tx.conversation.create({ data: { userId, state: {} } })).id;
    const c = await lockConversation(tx, userId, id);
    const running = await tx.turn.findFirst({ where: { conversationId: id, status: "RUNNING", leaseExpiresAt: { gt: new Date() } } });
    if (running) throw new AppError("CONFLICT", "Genie is still finishing your previous message. Try again in a moment.", { reason: "TURN_RUNNING" });
    const { count } = await tx.turn.updateMany({ where: { conversationId: id, status: "RUNNING" }, data: { status: "EXPIRED" } });
    const data = { conversationId: id, status: "RUNNING" as const, leaseExpiresAt: lease() };
    await tx.turn.upsert({ where: { id: b.turn_id }, create: { id: b.turn_id, userId, ...data }, update: data });
    c.state.messages = [...(c.state.messages ?? []), b.message];
    await save(tx, id, c.state);
    // `interrupted`: an earlier turn vanished, so nobody told the agent what it had done.
    return { conversation_id: id, agent: c.state.agent ?? null, stop_requested: !!early?.stopRequestedAt, interrupted: count > 0 };
  });
}

/** Shows that the turn is still alive, and says whether it should stop. */
export async function beat(ctx: Ctx, userId: string, id: string) {
  const { count } = await ctx.prisma.turn.updateMany({ where: { id, userId, status: "RUNNING" }, data: { leaseExpiresAt: lease() } });
  const t = await ctx.prisma.turn.findFirst({ where: { id, userId }, select: { stopRequestedAt: true } });
  if (!t) throw new AppError("NOT_FOUND", "No such turn");
  // A turn that lost its place must not act any more either.
  return { stop: !count || !!t.stopRequestedAt };
}

/** Stopping a known turn takes no user lock, because it must get through while an order is being placed. */
export async function stopTurn(ctx: Ctx, userId: string, id: string) {
  z.uuid().parse(id);
  const flag = async (tx: Tx) => (await tx.turn.updateMany({ where: { id, userId, finishedAt: null }, data: { stopRequestedAt: new Date() } })).count > 0;
  if (!(await flag(ctx.prisma))) {
    // Perhaps the message has not arrived yet: leave word, so that it is stopped when it does. Same lock order as startTurn.
    await withUserLock(ctx, userId, async (tx) => {
      if (await flag(tx) || (await tx.turn.findUnique({ where: { id } }))) return;
      const now = new Date();
      await tx.turn.create({ data: { id, userId, status: "CANCELLED", stopRequestedAt: now, leaseExpiresAt: now } });
    });
  }
  const t = await ctx.prisma.turn.findFirst({ where: { id, userId }, select: { status: true, finishedAt: true } });
  if (!t) throw new AppError("NOT_FOUND", "No such turn");
  return { status: t.status, finished: !!t.finishedAt };
}

/** Stores the reply, the agent's memory and the model evidence together. Safe to repeat. */
export async function finishTurn(ctx: Ctx, userId: string, id: string, input: unknown) {
  const b = finishBody.parse(input);
  const known = await ctx.prisma.turn.findFirst({ where: { id, userId } });
  if (!known?.conversationId) throw new AppError("NOT_FOUND", "No such turn");
  const conversationId = known.conversationId;
  return ctx.prisma.$transaction(async (tx) => {
    const c = await lockConversation(tx, userId, conversationId);
    const turn = await tx.turn.findUniqueOrThrow({ where: { id } });
    if (turn.finishedAt) return { saved: true };
    // Another turn took over while this one was silent. Its words are kept, but the newer memory stays.
    if (turn.status === "RUNNING") c.state.agent = b.agent;
    else if (c.state.agent) c.state.agent.interrupted = true;
    const messages = c.state.messages ?? [];
    const asked = messages.findIndex((m) => m.turn === id);
    c.state.messages = asked < 0 ? [...messages, b.message] : messages.toSpliced(asked + 1, 0, b.message);
    await save(tx, conversationId, c.state);
    await tx.turn.update({ where: { id }, data: { status: b.status, finishedAt: new Date() } });
    await tx.modelResponse.createMany({
      data: b.responses.map((r) => ({
        turnId: id, conversationId, provider: r.provider, endpoint: r.endpoint, responseId: r.response_id, model: r.model, requestedModel: r.requested_model, status: r.status, at: new Date(r.at),
      })),
    });
    return { saved: true };
  }, { timeout: 15_000, maxWait: 15_000 });
}

export const runningTurn = async (tx: Tx, conversationId: string) =>
  (await tx.turn.findFirst({ where: { conversationId, status: "RUNNING", leaseExpiresAt: { gt: new Date() } }, select: { id: true } }))?.id ?? null;
