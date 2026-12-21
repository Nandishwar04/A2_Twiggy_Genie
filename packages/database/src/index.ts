import { PrismaClient } from "@prisma/client";

export * from "@prisma/client";
export const createPrisma = (url?: string) => new PrismaClient(url ? { datasourceUrl: url } : undefined);
