import type { Prisma, PrismaClient, User } from "@twiggy/database";
import type { Config } from "./config";

export interface Ctx {
  prisma: PrismaClient;
  config: Config;
  /** Injectable so expiry and opening hours can be tested without waiting. */
  now: () => Date;
}
export type Tx = Prisma.TransactionClient;

/**
 * Runs `fn` while holding the user's row lock. Every cart, preview, order and
 * profile write goes through here, so two requests from one user cannot interleave.
 */
export function withUserLock<T>(ctx: Ctx, userId: string, fn: (tx: Tx, user: User) => Promise<T>): Promise<T> {
  return ctx.prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${userId} FOR UPDATE`;
      return fn(tx, await tx.user.findUniqueOrThrow({ where: { id: userId } }));
    },
    { timeout: 15_000, maxWait: 15_000 },
  );
}
