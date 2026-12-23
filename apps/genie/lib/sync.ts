import type { CartView, OrderView, PreviewView } from "@twiggy/shared";

/** Answers can arrive out of order, and an order's timeline only ever grows. A different order replaces this one only if it was placed later. */
export function newerOrder(now: OrderView | null, next: OrderView): OrderView {
  if (!now) return next;
  if (now.order_id === next.order_id) return next.timeline.length < now.timeline.length ? now : next;
  return next.placed_at < now.placed_at ? now : next;
}

/** Whether a preview still describes the cart. The server checks this again when the order is placed. */
export const describes = (p: PreviewView, c: CartView) => {
  const lines = (x: { items: CartView["items"] }) => JSON.stringify(x.items.map((i) => [i.dish_id, i.quantity, i.unit_price]).sort());
  return p.restaurant.restaurant_id === c.restaurant?.restaurant_id && p.total === c.total && lines(p) === lines(c);
};

export const isActive = (o: OrderView) => o.status !== "DELIVERED" && o.status !== "CANCELLED";
