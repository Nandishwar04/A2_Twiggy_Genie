import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Confirmation, OrderStatus, Prisma, User } from "@twiggy/database";
import { AppError, confirmationText, toPaise, toRupees, type CartView, type OrderView, type PreviewView } from "@twiggy/shared";
import { emptyCart, loadCart, quote } from "./cart";
import { withUserLock, type Ctx } from "./context";

/** Orders can be cancelled until the kitchen starts cooking. */
export const CANCELLABLE: OrderStatus[] = ["PLACED", "ACCEPTED"];
export const NEXT: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: "ACCEPTED", ACCEPTED: "PREPARING", PREPARING: "OUT_FOR_DELIVERY", OUT_FOR_DELIVERY: "DELIVERED",
};

function assertOrderable(cart: CartView) {
  if (!cart.issues.length) return;
  const code = (["CART_EMPTY", "RESTAURANT_CLOSED", "OUT_OF_DELIVERY_AREA"] as const).find((c) => cart.issues.every((i) => i.code === c));
  throw new AppError(code ?? "CART_INVALID", cart.issues.map((i) => i.message).join(". "), { issues: cart.issues });
}

type Snapshot = Pick<PreviewView, "restaurant" | "items" | "subtotal" | "delivery_fee" | "total" | "eta_minutes" | "delivery_address">;

function previewView(ctx: Ctx, c: Confirmation): PreviewView {
  const approved = c.requiredApprovals.every((a) => c.approvals.includes(a));
  const view = {
    ...(c.snapshot as unknown as Snapshot),
    confirmation_id: c.id, expires_at: c.expiresAt.toISOString(), required_approvals: c.requiredApprovals, approved,
    approval_url: approved ? null : `${ctx.config.genieUrl}/approve/${c.id}`,
  };
  return {
    ...view, confirmation_text: confirmationText(view),
    next_step: approved
      ? "Show confirmation_text to the user in full. Call place_order only after the user explicitly confirms it."
      : "Show confirmation_text to the user in full. This total needs the user's own approval at approval_url before place_order can succeed. No tool can grant it.",
  };
}

export async function preview(ctx: Ctx, userId: string, body: unknown): Promise<PreviewView> {
  const { max_total } = z.strictObject({ max_total: z.number().positive().optional() }).parse(body ?? {});
  return withUserLock(ctx, userId, async (tx, user) => {
    const cart = await loadCart(tx, userId);
    const q = quote(ctx, user, cart);
    assertOrderable(q.view);
    const cap = max_total === undefined ? null : toPaise(max_total);
    if (cap !== null && q.totals.total > cap) {
      throw new AppError("MAX_TOTAL_EXCEEDED", `The total is ₹${toRupees(q.totals.total)}, above the requested limit of ₹${max_total}`);
    }
    const snapshot: Snapshot = {
      restaurant: { restaurant_id: q.view.restaurant!.restaurant_id, name: q.view.restaurant!.name }, items: q.view.items,
      subtotal: q.view.subtotal, delivery_fee: q.view.delivery_fee, total: q.view.total, eta_minutes: q.view.eta_minutes!, delivery_address: q.address,
    };
    const c = await tx.confirmation.create({
      data: {
        id: `cnf_${randomBytes(18).toString("base64url")}`, userId, cartId: cart.id, cartVersion: cart.version, snapshotHash: q.hash,
        snapshot: snapshot as unknown as Prisma.InputJsonValue, totalPaise: q.totals.total, maxTotalPaise: cap,
        requiredApprovals: q.requiredApprovals, approvals: [], createdAt: ctx.now(), expiresAt: new Date(ctx.now().getTime() + ctx.config.confirmationTtlMs),
      },
    });
    return previewView(ctx, c);
  });
}

/** Another user's confirmation is indistinguishable from one that does not exist. */
async function ownConfirmation(tx: Prisma.TransactionClient, userId: string, id: string) {
  const c = await tx.confirmation.findFirst({ where: { id, userId }, include: { order: { select: { id: true } } } });
  if (!c) throw new AppError("CONFIRMATION_NOT_FOUND", "No such confirmation. Call preview_order first.");
  return c;
}

function assertUsable(ctx: Ctx, c: Awaited<ReturnType<typeof ownConfirmation>>) {
  if (c.consumedAt) throw new AppError("CONFIRMATION_CONSUMED", "This confirmation has already been used", { order_id: c.order?.id });
  if (c.expiresAt <= ctx.now()) throw new AppError("CONFIRMATION_EXPIRED", "This confirmation has expired. Preview the order again.");
}

export async function getConfirmation(ctx: Ctx, userId: string, id: string) {
  const c = await ownConfirmation(ctx.prisma, userId, id);
  assertUsable(ctx, c);
  return previewView(ctx, c);
}

/**
 * Records the user's additional approval for an over-budget or above-₹2,000 order.
 * It is not exposed as an MCP tool, so no sequence of tool calls can satisfy it.
 */
export async function approve(ctx: Ctx, userId: string, id: string, body: unknown) {
  const b = z.strictObject({ acknowledge: z.array(z.enum(["OVER_BUDGET", "HIGH_VALUE"])).min(1), total: z.number() }).parse(body);
  return withUserLock(ctx, userId, async (tx) => {
    const c = await ownConfirmation(tx, userId, id);
    assertUsable(ctx, c);
    if (toPaise(b.total) !== c.totalPaise) throw new AppError("APPROVAL_MISMATCH", "The approved total does not match this order");
    const updated = await tx.confirmation.update({
      where: { id }, data: { approvals: [...new Set([...c.approvals, ...b.acknowledge])], approvedAt: ctx.now() },
    });
    return previewView(ctx, updated);
  });
}

const orderInclude = { restaurant: true, events: { orderBy: { at: "asc" } } } satisfies Prisma.OrderInclude;
type FullOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

const orderView = (o: FullOrder): OrderView => ({
  order_id: o.id, status: o.status, restaurant: { restaurant_id: o.restaurantId, name: o.restaurant.name },
  items: o.items as unknown as OrderView["items"], subtotal: toRupees(o.subtotalPaise), delivery_fee: toRupees(o.deliveryFeePaise),
  total: toRupees(o.totalPaise), delivery_address: o.address as unknown as OrderView["delivery_address"], eta_minutes: o.etaMinutes,
  cancellable: CANCELLABLE.includes(o.status), placed_at: o.createdAt.toISOString(),
  estimated_delivery_at: new Date(o.createdAt.getTime() + o.etaMinutes * 60_000).toISOString(),
  timeline: o.events.map((e) => ({ status: e.status, at: e.at.toISOString() })),
});

export async function placeOrder(ctx: Ctx, userId: string, body: unknown): Promise<OrderView> {
  const { confirmation_id: id } = z.strictObject({ confirmation_id: z.string().min(1).max(100) }).parse(body);
  return withUserLock(ctx, userId, async (tx, user) => {
    const c = await ownConfirmation(tx, userId, id);
    assertUsable(ctx, c);
    const cart = await loadCart(tx, userId);
    if (cart.id !== c.cartId || cart.version !== c.cartVersion) {
      throw new AppError("CONFIRMATION_STALE", "The cart changed after this preview. Preview the order again.");
    }
    // Re-run every rule against current data: diet, allergens, availability, opening, area.
    const q = quote(ctx, user, cart);
    assertOrderable(q.view);
    if (q.hash !== c.snapshotHash) {
      throw new AppError("CONFIRMATION_STALE", "Prices or delivery details changed after this preview. Preview the order again.");
    }
    if (c.maxTotalPaise !== null && q.totals.total > c.maxTotalPaise) throw new AppError("MAX_TOTAL_EXCEEDED", "The total is above the requested limit");
    const missing = q.requiredApprovals.filter((a) => !c.approvals.includes(a));
    if (missing.length) {
      throw new AppError("APPROVAL_REQUIRED",
        `₹${q.view.total} ${missing.includes("HIGH_VALUE") ? "is above ₹2,000" : `is above the user's budget of ₹${q.view.budget.limit}`}, so the user has to approve it themselves first. This cannot be done with a tool call.`,
        { missing_approvals: missing, total: q.view.total, approval_url: `${ctx.config.genieUrl}/approve/${c.id}` });
    }

    // Compare-and-set on top of the user lock; Order.confirmationId is also unique.
    const now = ctx.now();
    const { count } = await tx.confirmation.updateMany({ where: { id, userId, consumedAt: null }, data: { consumedAt: now } });
    if (count !== 1) throw new AppError("CONFIRMATION_CONSUMED", "This confirmation has already been used");
    const order = await tx.order.create({
      data: {
        userId, restaurantId: cart.restaurantId!, confirmationId: id, items: q.view.items as unknown as Prisma.InputJsonValue,
        subtotalPaise: q.totals.subtotal, deliveryFeePaise: q.totals.fee, totalPaise: q.totals.total, address: q.address,
        prepMinutes: q.prep, travelMinutes: q.travel, etaMinutes: q.prep + q.travel, createdAt: now,
        nextTransitionAt: new Date(now.getTime() + ctx.config.orderStageMs), events: { create: { status: "PLACED", at: now } },
      },
      include: orderInclude,
    });
    await emptyCart(tx, userId);
    return orderView(order);
  });
}

export async function listOrders(ctx: Ctx, user: User) {
  const rows = await ctx.prisma.order.findMany({ where: { userId: user.id }, include: orderInclude, orderBy: { createdAt: "desc" }, take: 20 });
  return { orders: rows.map(orderView) };
}

/** `latest` resolves to the user's most recent order. */
export async function getOrder(ctx: Ctx, userId: string, id: string) {
  const o = await ctx.prisma.order.findFirst({
    where: { userId, ...(id === "latest" ? {} : { id }) }, include: orderInclude, orderBy: { createdAt: "desc" },
  });
  if (!o) throw new AppError("NOT_FOUND", id === "latest" ? "There are no orders yet" : "Order not found");
  return orderView(o);
}

export async function cancelOrder(ctx: Ctx, userId: string, id: string) {
  await ctx.prisma.$transaction(async (tx) => {
    // Conditional update, so this cannot race the simulator moving the order to PREPARING.
    const { count } = await tx.order.updateMany({
      where: { id, userId, status: { in: CANCELLABLE } }, data: { status: "CANCELLED", nextTransitionAt: null },
    });
    if (count) await tx.orderEvent.create({ data: { orderId: id, status: "CANCELLED", at: ctx.now() } });
    else {
      const o = await tx.order.findFirst({ where: { id, userId }, select: { status: true } });
      if (!o) throw new AppError("NOT_FOUND", "Order not found");
      throw new AppError("ORDER_NOT_CANCELLABLE", `An order that is ${o.status} can no longer be cancelled`, { status: o.status });
    }
  });
  return getOrder(ctx, userId, id);
}

/** Moves every due order one step along. Safe to run from several processes at once. */
export async function advanceOrders(ctx: Ctx) {
  const now = ctx.now();
  const due = await ctx.prisma.order.findMany({ where: { nextTransitionAt: { lte: now } }, select: { id: true, status: true }, take: 200 });
  let moved = 0;
  for (const o of due) {
    const next = NEXT[o.status];
    if (!next) continue;
    await ctx.prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: o.id, status: o.status, nextTransitionAt: { lte: now } },
        data: { status: next, nextTransitionAt: next === "DELIVERED" ? null : new Date(now.getTime() + ctx.config.orderStageMs) },
      });
      if (count) { await tx.orderEvent.create({ data: { orderId: o.id, status: next, at: now } }); moved++; }
    });
  }
  return moved;
}

export function startSimulator(ctx: Ctx) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await advanceOrders(ctx); } catch (e) { console.error("order simulator:", (e as Error).message); } finally { busy = false; }
  }, Math.min(1000, ctx.config.orderStageMs));
  timer.unref();
  return () => clearInterval(timer);
}
