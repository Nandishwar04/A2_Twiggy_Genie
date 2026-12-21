import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import type { User } from "@twiggy/database";
import {
  ALLERGENS, AppError, DIETS, cleanText, locateAddress, normaliseCity, normaliseUserAllergens, toPaise, toRupees, type UserView,
} from "@twiggy/shared";
import { withUserLock, type Ctx } from "./context";

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const scrypt = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) => scryptCb(password, salt, 32, SCRYPT, (e, key) => (e ? fail(e) : ok(key))));

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await scrypt(password, salt)).toString("base64")}`;
}
async function verifyPassword(password: string, stored: string) {
  const [, salt, key] = stored.split("$");
  const expected = Buffer.from(key ?? "", "base64");
  const actual = await scrypt(password, Buffer.from(salt ?? "", "base64"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
const dummyHash = hashPassword(randomUUID());

const ISSUER = "twiggy";
export const issueToken = (ctx: Ctx, user: User) =>
  new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(user.id).setIssuer(ISSUER)
    .setIssuedAt().setExpirationTime("7d").sign(ctx.config.jwtSecret);

declare module "express-serve-static-core" {
  interface Request { user?: User }
}

export const requireAuth = (ctx: Ctx) => async (req: Request, _res: Response, next: NextFunction) => {
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
  if (!token) throw new AppError("UNAUTHENTICATED", "Send an Authorization: Bearer <token> header");
  let sub: string | undefined;
  try {
    sub = (await jwtVerify(token, ctx.config.jwtSecret, { issuer: ISSUER, algorithms: ["HS256"] })).payload.sub;
  } catch {
    throw new AppError("UNAUTHENTICATED", "Token is invalid or expired");
  }
  const user = sub ? await ctx.prisma.user.findUnique({ where: { id: sub } }) : null;
  if (!user) throw new AppError("UNAUTHENTICATED", "Token is invalid or expired");
  req.user = user;
  next();
};

export function parseAllergens(input: readonly string[]): string[] {
  const { allergens, unsupported } = normaliseUserAllergens(input);
  if (unsupported.length) {
    // Accepting an allergen we cannot check against the menu would be a false promise.
    throw new AppError("VALIDATION_ERROR", `Unsupported allergen: ${unsupported.join(", ")}`, { supported: ALLERGENS });
  }
  return allergens;
}

const diet = z.enum(DIETS);
const budget = z.number().positive().max(100_000).nullable();
const city = z.string().trim().min(2).max(60);
const address = z.string().trim().max(200);
const allergens = z.array(z.string().max(60)).max(30);

const signupBody = z.strictObject({
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  name: z.string().trim().min(1).max(80),
  city, address: address.default(""), diet, allergens: allergens.default([]), budget: budget.default(null),
});
const loginBody = z.strictObject({ email: z.string().transform((e) => e.trim().toLowerCase()), password: z.string().max(200) });
const profileBody = z.strictObject({
  name: z.string().trim().min(1).max(80), city, address, diet, allergens, budget,
}).partial();
const evalBody = z.object({ diet, allergens: allergens.default([]), city: city.default("Hyderabad"), budget: budget.default(null) });

const place = (cityInput: string, line: string) => {
  const c = normaliseCity(cleanText(cityInput, 60));
  const at = locateAddress(c, line);
  return { city: c, addressLine: cleanText(line, 200), lat: at?.lat ?? null, lng: at?.lng ?? null };
};
const paise = (b: number | null) => (b === null ? null : toPaise(b));

export const userView = (u: User): UserView => ({
  id: u.id, email: u.email, name: u.name, is_eval: u.isEval, diet: u.diet, allergens: u.allergens,
  budget: u.budgetPaise === null ? null : toRupees(u.budgetPaise), address: u.addressLine, city: u.city,
});

export async function signup(ctx: Ctx, body: unknown) {
  const b = signupBody.parse(body);
  const data = {
    email: b.email, name: cleanText(b.name, 80), passwordHash: await hashPassword(b.password), diet: b.diet,
    allergens: parseAllergens(b.allergens), budgetPaise: paise(b.budget), ...place(b.city, b.address), cart: { create: {} },
  };
  try {
    const user = await ctx.prisma.user.create({ data });
    return { token: await issueToken(ctx, user), user: userView(user) };
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new AppError("EMAIL_TAKEN", "An account with this email already exists");
    throw e;
  }
}

export async function login(ctx: Ctx, body: unknown) {
  const b = loginBody.parse(body);
  const user = await ctx.prisma.user.findUnique({ where: { email: b.email } });
  // Always do the hashing work so response time does not reveal which emails exist.
  const ok = await verifyPassword(b.password, user?.passwordHash ?? (await dummyHash));
  if (!user?.passwordHash || !ok) throw new AppError("INVALID_CREDENTIALS", "Email or password is incorrect");
  return { token: await issueToken(ctx, user), user: userView(user) };
}

export async function updateProfile(ctx: Ctx, userId: string, body: unknown) {
  const b = profileBody.parse(body);
  return withUserLock(ctx, userId, async (tx, user) => {
    const moved = b.city !== undefined || b.address !== undefined;
    return userView(await tx.user.update({
      where: { id: userId },
      data: {
        name: b.name, diet: b.diet,
        ...(b.allergens ? { allergens: parseAllergens(b.allergens) } : {}),
        ...(b.budget !== undefined ? { budgetPaise: paise(b.budget) } : {}),
        ...(moved ? place(b.city ?? user.city, b.address ?? user.addressLine) : {}),
      },
    }));
  });
}

/**
 * Always inserts a brand-new user. The email is generated here, no identifier is
 * accepted from the caller, and there is no password, so this can neither return
 * nor take over an existing account.
 */
export async function createEvalToken(ctx: Ctx, body: unknown) {
  const b = evalBody.parse(body);
  const user = await ctx.prisma.user.create({
    data: {
      email: `eval-${randomUUID()}@eval.twiggy.invalid`, name: "Eval User", isEval: true, diet: b.diet,
      allergens: parseAllergens(b.allergens), budgetPaise: paise(b.budget),
      ...place(b.city, "Evaluation address"), cart: { create: {} },
    },
  });
  return { token: await issueToken(ctx, user) };
}
