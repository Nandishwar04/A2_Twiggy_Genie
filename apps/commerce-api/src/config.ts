import { z } from "zod";

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  COMMERCE_PORT: z.coerce.number().default(4000),
  // PORT is what most hosts inject; it wins when present.
  PORT: z.coerce.number().optional(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters (run `npm run setup`)"),
  EVAL_TOKEN_ENABLED: bool.default(true),
  CONFIRMATION_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  ORDER_STAGE_SECONDS: z.coerce.number().positive().default(30),
  DEFAULT_DELIVERY_FEE: z.coerce.number().min(0).default(0),
  GENIE_PUBLIC_URL: z.string().default("http://localhost:3000"),
});

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const e = schema.parse(env);
  return {
    port: e.PORT ?? e.COMMERCE_PORT,
    jwtSecret: new TextEncoder().encode(e.JWT_SECRET),
    evalTokenEnabled: e.EVAL_TOKEN_ENABLED,
    confirmationTtlMs: e.CONFIRMATION_TTL_SECONDS * 1000,
    orderStageMs: e.ORDER_STAGE_SECONDS * 1000,
    defaultDeliveryFeePaise: Math.round(e.DEFAULT_DELIVERY_FEE * 100),
    genieUrl: e.GENIE_PUBLIC_URL.replace(/\/$/, ""),
  };
}
export type Config = ReturnType<typeof loadConfig>;
