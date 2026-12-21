import { z } from "zod";
import type { Prisma } from "@twiggy/database";
import { AppError } from "@twiggy/shared";
import type { Ctx } from "./context";
import { runningTurn } from "./turns";

const uuid = z.uuid();
const body = z.strictObject({ version: z.number().int().min(0), state: z.record(z.string(), z.unknown()) });

export async function latestConversation(ctx: Ctx, userId: string) {
  // One snapshot, so that a turn starting or finishing right now cannot look like one that was abandoned.
  return ctx.prisma.$transaction(async (tx) => {
    const c = await tx.conversation.findFirst({ where: { userId }, orderBy: { updatedAt: "desc" } });
    return c ? { id: c.id, version: c.version, state: c.state, running_turn: await runningTurn(tx, c.id) } : null;
  }, { isolationLevel: "RepeatableRead" });
}

export async function getConversation(ctx: Ctx, userId: string, id: string) {
  const c = uuid.safeParse(id).success ? await ctx.prisma.conversation.findFirst({ where: { id, userId } }) : null;
  if (!c) throw new AppError("NOT_FOUND", "Conversation not found");
  return { id: c.id, version: c.version, state: c.state };
}

export async function createConversation(ctx: Ctx, userId: string) {
  const c = await ctx.prisma.conversation.create({ data: { userId, state: {} } });
  return { id: c.id, version: c.version, state: c.state };
}

/** Replaces a whole conversation. Genie adds to it through turns.ts instead. The version stops an overwrite of anything newer. */
export async function saveConversation(ctx: Ctx, userId: string, id: string, input: unknown) {
  const b = body.parse(input);
  uuid.parse(id);
  const { count } = await ctx.prisma.conversation.updateMany({
    where: { id, userId, version: b.version }, data: { state: b.state as Prisma.InputJsonValue, version: { increment: 1 } },
  });
  if (!count) throw new AppError("CONFLICT", "The conversation changed in another tab. Reload to continue.");
  return { id, version: b.version + 1 };
}
