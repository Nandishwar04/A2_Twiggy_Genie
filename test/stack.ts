/** Boots the real Commerce API and MCP server on free ports, each test file in its own database schema. */
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { createPrisma, type Prisma } from "@twiggy/database";
import { ROOT } from "../scripts/env";
import { applyDataset, loadDirectory } from "../scripts/importer";
import { startServices } from "../scripts/services";
import { loadConfig } from "../apps/commerce-api/src/config";
import type { Ctx } from "../apps/commerce-api/src/context";

export interface Reply<T = any> { status: number; body: T }

export async function startStack(schema: string, env: Record<string, string> = {}, data: { dir: string; source: "DATASET" | "FIXTURE" } = { dir: "fixtures", source: "FIXTURE" }) {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error("TEST_DATABASE_URL is not set; run `npm run setup`");
  const url = `${base}?schema=test_${schema}&connection_limit=8`;
  const prisma = createPrisma(url);
  await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "test_${schema}" CASCADE`);
  await promisify(execFile)(resolve(ROOT, "node_modules/.bin/prisma"), ["migrate", "deploy", "--schema", resolve(ROOT, "packages/database/prisma/schema.prisma")], { env: { ...process.env, DATABASE_URL: url } });
  await applyDataset(prisma, loadDirectory(resolve(ROOT, data.dir), data.source));

  const clock = {
    offsetMs: 0,
    /** Moves the services' clock to a time of day in India, e.g. at("18:00") or at("22:59:59"). */
    at(time: string) {
      const [h, m, sec = 0] = time.split(":").map(Number) as [number, number, number?];
      const sinceMidnight = (Date.now() + 330 * 60_000) % 86_400_000;
      clock.offsetMs = (h * 3600 + m * 60 + sec) * 1000 - sinceMidnight;
    },
  };
  const ctx: Ctx = {
    prisma, config: loadConfig({ JWT_SECRET: "test-secret-that-is-long-enough-123456", ...env }),
    now: () => new Date(Date.now() + clock.offsetMs),
  };
  const { close, ...urls } = await startServices(ctx, { rateLimits: false });

  const api = async (token: string | null, method: string, path: string, body?: unknown): Promise<Reply> => {
    const r = await fetch(urls.commerceUrl + path, {
      method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  const user = async (p: { diet?: string; allergens?: string[]; city?: string; budget?: number | null } = {}) => {
    const r = await api(null, "POST", "/api/eval/token", { diet: "nonveg", allergens: [], city: "Hyderabad", budget: 5000, ...p });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
    const token = r.body.token as string;
    return {
      token,
      get: (path: string) => api(token, "GET", path),
      post: (path: string, body: unknown = {}) => api(token, "POST", path, body),
      patch: (path: string, body: unknown) => api(token, "PATCH", path, body),
      del: (path: string) => api(token, "DELETE", path),
      add: (dish_id: string, quantity = 1, extra: object = {}) => api(token, "POST", "/api/cart/items", { dish_id, quantity, ...extra }),
    };
  };
  let n = 0;
  /** A private restaurant with one dish, for tests that change catalogue data. */
  const ownDish = async (dish: Partial<Prisma.DishUncheckedCreateInput> = {}, restaurant: Partial<Prisma.RestaurantCreateInput> = {}) => {
    const id = `t-${++n}`;
    await prisma.restaurant.create({ data: { id, source: "FIXTURE", name: `Test ${id}`, city: "Hyderabad", raw: {}, lat: 17.4, lng: 78.47, ...restaurant } });
    await prisma.dish.create({ data: { id: `${id}-d`, source: "FIXTURE", restaurantId: id, name: `Dish ${id}`, pricePaise: 10000, diet: "VEG", allergenStatus: "KNOWN", allergens: [], raw: {}, ...dish } });
    return { restaurantId: id, dishId: `${id}-d` };
  };
  return {
    prisma, ctx, clock, api, user, ownDish, ...urls, databaseUrl: url,
    close: async () => { await close(); await prisma.$disconnect(); },
  };
}
export type Stack = Awaited<ReturnType<typeof startStack>>;
