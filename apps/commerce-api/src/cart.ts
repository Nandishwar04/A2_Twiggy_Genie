import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma, User } from "@twiggy/database";
import {
  AppError, DIETS, HIGH_VALUE_THRESHOLD_PAISE, deliveryDistance, dishViolations, isRestaurantOpen, prepMinutes, toRupees, travelMinutes,
  type CartView, type LineView,
} from "@twiggy/shared";
import { parseAllergens } from "./auth";
import { closedMessage, deliveryFee, restrictionsFor } from "./catalog";
import { withUserLock, type Ctx, type Tx } from "./context";

export const MAX_QUANTITY = 20;

const include = {
  restaurant: true,
  items: { include: { dish: true }, orderBy: { addedAt: "asc" } },
} satisfies Prisma.CartInclude;
export type FullCart = Prisma.CartGetPayload<{ include: typeof include }>;

export const loadCart = (tx: Tx, userId: string) => tx.cart.findUniqueOrThrow({ where: { userId }, include });

/**
 * Prices and re-checks a cart from current database state. This is the only place
 * totals are computed, and view, preview and placement all use it, so they cannot
 * disagree about what is allowed or what it costs.
 */
export function quote(ctx: Ctx, user: User, cart: FullCart) {
  const r = cart.restaurant;
  const restrictions = restrictionsFor(user, { diets: cart.extraDiets, allergens: cart.extraAllergens });
  const issues: CartView["issues"] = [];
  const lines: LineView[] = cart.items.map(({ dish, quantity }) => {
    for (const v of dishViolations(dish, restrictions)) issues.push({ code: v.code, message: `${dish.name}: ${v.message}`, dish_id: dish.id });
    if (!dish.available || dish.restaurantId !== cart.restaurantId) {
      issues.push({ code: "DISH_UNAVAILABLE", message: `${dish.name} is no longer available`, dish_id: dish.id });
    }
    return {
      dish_id: dish.id, name: dish.name, quantity, unit_price: toRupees(dish.pricePaise), line_total: toRupees(dish.pricePaise * quantity),
      diet: dish.diet, allergens: dish.allergens,
    };
  });
  const subtotal = cart.items.reduce((s, i) => s + i.dish.pricePaise * i.quantity, 0);
  const active = r !== null && cart.items.length > 0;
  const fee = active ? deliveryFee(ctx, r) : 0;
  const total = subtotal + fee;
  const open = r !== null && isRestaurantOpen(r, ctx.now());
  if (!cart.items.length) issues.push({ code: "CART_EMPTY", message: "The cart is empty" });
  if (active && !open) issues.push({ code: "RESTAURANT_CLOSED", message: closedMessage(ctx, r) });
  if (active && r.city !== user.city) issues.push({ code: "OUT_OF_DELIVERY_AREA", message: `${r.name} does not deliver to ${user.city}` });
  if (active && r.minOrderPaise !== null && subtotal < r.minOrderPaise) {
    issues.push({ code: "MIN_ORDER", message: `${r.name} has a minimum order of ₹${toRupees(r.minOrderPaise)}` });
  }
  const distance = active ? deliveryDistance(user, r).km : null;
  const prep = active ? prepMinutes(cart.items.map((i) => i.dish.prepMinutes), r.avgPrepMinutes) : null;
  const travel = distance === null ? null : travelMinutes(distance);
  const address = { line: user.addressLine, city: user.city };

  const requiredApprovals: string[] = [];
  if (user.budgetPaise !== null && total > user.budgetPaise) requiredApprovals.push("OVER_BUDGET");
  if (total > HIGH_VALUE_THRESHOLD_PAISE) requiredApprovals.push("HIGH_VALUE");

  const view: CartView = {
    cart_version: cart.version,
    restaurant: active ? { restaurant_id: r.id, name: r.name, is_open: open } : null,
    items: lines, item_count: cart.items.reduce((s, i) => s + i.quantity, 0),
    subtotal: toRupees(subtotal), delivery_fee: toRupees(fee), total: toRupees(total),
    prep_minutes: prep, travel_minutes: travel, eta_minutes: prep === null || travel === null ? null : prep + travel, distance_km: distance,
    budget: { limit: user.budgetPaise === null ? null : toRupees(user.budgetPaise), exceeded: requiredApprovals.includes("OVER_BUDGET") },
    restrictions: { diets: [...restrictions.diets], allergens: [...restrictions.allergens] },
    issues,
  };
  // Everything the user is asked to agree to. ETA is left out because it is an estimate.
  const snapshot = {
    restaurant_id: r?.id ?? null,
    items: cart.items.map((i) => [i.dishId, i.dish.name, i.quantity, i.dish.pricePaise] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    subtotal, fee, total, address,
  };
  const hash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  return { view, totals: { subtotal, fee, total }, prep: prep ?? 0, travel: travel ?? 0, address, requiredApprovals, hash };
}

export async function viewCart(ctx: Ctx, user: User) {
  return quote(ctx, user, await loadCart(ctx.prisma, user.id)).view;
}

const addBody = z.strictObject({
  dish_id: z.string().min(1).max(200),
  quantity: z.number().int().min(0).max(MAX_QUANTITY).default(1),
  mode: z.enum(["add", "set"]).default("add"),
  replace_cart: z.boolean().default(false),
  diet: z.enum(DIETS).optional(),
  exclude_allergens: z.array(z.string().max(60)).max(30).default([]),
});

const EMPTY = { restaurantId: null, extraDiets: [], extraAllergens: [] };

export async function addItem(ctx: Ctx, userId: string, body: unknown) {
  const b = addBody.parse(body);
  const extraAllergens = parseAllergens(b.exclude_allergens);
  if (b.mode === "add" && b.quantity === 0) throw new AppError("VALIDATION_ERROR", "quantity must be at least 1 when adding");
  return withUserLock(ctx, userId, async (tx, user) => {
    const cart = await loadCart(tx, userId);
    const existing = cart.items.find((i) => i.dishId === b.dish_id);
    if (b.mode === "set" && b.quantity === 0) {
      if (!existing) throw new AppError("NOT_FOUND", "That dish is not in the cart");
      return removeWithin(ctx, tx, user, cart, b.dish_id);
    }

    const dish = await tx.dish.findUnique({ where: { id: b.dish_id }, include: { restaurant: true } });
    if (!dish || !dish.restaurant.active) throw new AppError("NOT_FOUND", "Dish not found");
    const extraDiets = [...new Set([...cart.extraDiets, ...(b.diet ? [b.diet] : [])])];
    const allergens = [...new Set([...cart.extraAllergens, ...extraAllergens])];

    // Safety first: a restricted dish is reported as such even when it is also unavailable.
    const violations = dishViolations(dish, restrictionsFor(user, { diets: extraDiets, allergens }));
    if (violations.length) {
      throw new AppError("DISH_NOT_ALLOWED", `${dish.name} cannot be added. ${violations.map((v) => v.message).join(". ")}`, { violations });
    }
    if (!dish.available) throw new AppError("DISH_UNAVAILABLE", `${dish.name} is not available`);
    if (dish.restaurant.city !== user.city) throw new AppError("OUT_OF_DELIVERY_AREA", `${dish.restaurant.name} does not deliver to ${user.city}`);
    if (!isRestaurantOpen(dish.restaurant, ctx.now())) throw new AppError("RESTAURANT_CLOSED", closedMessage(ctx, dish.restaurant));

    const switching = cart.items.length > 0 && cart.restaurantId !== dish.restaurantId;
    if (switching && !b.replace_cart) {
      throw new AppError("RESTAURANT_MISMATCH", `The cart already has items from ${cart.restaurant?.name}. An order can only contain one restaurant; set replace_cart to start again with ${dish.restaurant.name}.`);
    }
    if (b.replace_cart) await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

    const base = b.mode === "add" && !b.replace_cart ? (existing?.quantity ?? 0) : 0;
    const quantity = base + b.quantity;
    if (quantity > MAX_QUANTITY) throw new AppError("VALIDATION_ERROR", `At most ${MAX_QUANTITY} of one dish per order`);
    await tx.cartItem.upsert({
      where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
      create: { cartId: cart.id, dishId: dish.id, quantity }, update: { quantity },
    });
    await tx.cart.update({
      where: { id: cart.id },
      data: { restaurantId: dish.restaurantId, extraDiets, extraAllergens: allergens, version: { increment: 1 } },
    });
    return quote(ctx, user, await loadCart(tx, userId)).view;
  });
}

async function removeWithin(ctx: Ctx, tx: Tx, user: User, cart: FullCart, dishId: string) {
  await tx.cartItem.deleteMany({ where: { cartId: cart.id, dishId } });
  const last = cart.items.every((i) => i.dishId === dishId);
  await tx.cart.update({ where: { id: cart.id }, data: { ...(last ? EMPTY : {}), version: { increment: 1 } } });
  return quote(ctx, user, await loadCart(tx, user.id)).view;
}

export const setQuantity = (ctx: Ctx, userId: string, dishId: string, body: unknown) => {
  const { quantity } = z.strictObject({ quantity: z.number().int().min(0).max(MAX_QUANTITY) }).parse(body);
  return withUserLock(ctx, userId, async (tx) => {
    const cart = await tx.cart.findUniqueOrThrow({ where: { userId }, include: { items: true } });
    if (!cart.items.some((i) => i.dishId === dishId)) throw new AppError("NOT_FOUND", "That dish is not in the cart");
  }).then(() => addItem(ctx, userId, { dish_id: dishId, quantity, mode: "set" }));
};

export const removeItem = (ctx: Ctx, userId: string, dishId: string) => addItem(ctx, userId, { dish_id: dishId, quantity: 0, mode: "set" });

export async function emptyCart(tx: Tx, userId: string) {
  await tx.cartItem.deleteMany({ where: { cart: { userId } } });
  await tx.cart.update({ where: { userId }, data: { ...EMPTY, version: { increment: 1 } } });
}

export const clearCart = (ctx: Ctx, userId: string) =>
  withUserLock(ctx, userId, async (tx, user) => {
    await emptyCart(tx, userId);
    return quote(ctx, user, await loadCart(tx, userId)).view;
  });
