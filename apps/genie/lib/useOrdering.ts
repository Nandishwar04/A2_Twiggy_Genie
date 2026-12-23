import { useCallback, useEffect, useRef, useState } from "react";
import type { CartView, DishView, OrderView, PreviewView, UserView } from "@twiggy/shared";
import { ActionError, errorText, rupees, tool } from "./client";
import type { Applied } from "./limits";
import { describes, isActive, newerOrder } from "./sync";
import type { StreamEvent } from "./types";

/** The cart, the preview and the latest order, as the server last reported them. Nothing here adds up a price. */
export function useOrdering(user: UserView, onFailedAdd: () => void) {
  const [cart, putCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<PreviewView | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [swap, setSwap] = useState<{ dish: DishView; applied: Applied } | null>(null);
  /** For screen readers: what a button just did. */
  const [said, setSaid] = useState("");

  /** Every cart from the server comes through here. Versions only go up, so a late older answer is ignored, and a preview that no longer describes the cart goes away. */
  const cartVersion = useRef(-1);
  const setCart = useCallback((c: CartView) => {
    if (c.cart_version < cartVersion.current) return;
    cartVersion.current = c.cart_version;
    putCart(c);
    setPreview((p) => (p && describes(p, c) ? p : null));
  }, []);
  const refreshCart = useCallback(async () => { try { setCart(await tool<CartView>("view_cart")); } catch (e) { setError(errorText(e)); } }, [setCart]);
  /** Reads the cart and the latest order from the server, whatever this page believes. */
  const refresh = useCallback(async () => {
    const latest = tool<OrderView>("track_order").then((o) => setOrder((now) => (isActive(o) || now?.order_id === o.order_id ? newerOrder(now, o) : now))).catch(() => { /* no orders yet */ });
    await Promise.all([refreshCart(), latest]);
  }, [refreshCart]);

  // Follow an active order until it reaches the door.
  const tracking = order && isActive(order) ? order.order_id : null;
  useEffect(() => {
    if (!tracking) return;
    const t = setInterval(() => { tool<OrderView>("track_order", { order_id: tracking }).then((o) => setOrder((now) => (now?.order_id === tracking ? newerOrder(now, o) : now))).catch(() => {}); }, 4000);
    return () => clearInterval(t);
  }, [tracking]);

  const cartChanged = (c: CartView) => { setCart(c); setPreview(null); setError(""); if (c.items.length) setOrder((o) => (o && isActive(o) ? o : null)); };
  const mutate = async (fn: () => Promise<void>) => { setBusy(true); setError(""); try { await fn(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } };

  const add = async (dish: DishView, applied: Applied, replace = false): Promise<boolean> => {
    try {
      // Carry the restrictions of the search it came from ("no peanuts") into the cart.
      const extraDiet = applied.diets.find((d) => d !== user.diet);
      const c = await tool<CartView>("add_to_cart", { dish_id: dish.dish_id, exclude_allergens: applied.exclude_allergens, ...(extraDiet ? { diet: extraDiet } : {}), ...(replace ? { replace_cart: true } : {}) });
      cartChanged(c); setSwap(null); setSaid(`${dish.name} is in your cart. The total is ${rupees(c.total)}.`);
      return true;
    } catch (e) {
      if (e instanceof ActionError && e.code === "RESTAURANT_MISMATCH") setSwap({ dish, applied });
      else { setSwap(null); setError(errorText(e)); onFailedAdd(); }
      return false;
    }
  };
  const setQuantity = (dish_id: string, quantity: number) => void mutate(async () => {
    const c = await tool<CartView>("add_to_cart", { dish_id, quantity, mode: "set" });
    cartChanged(c); setSaid(c.items.length ? `Cart changed. The total is ${rupees(c.total)}.` : "Your cart is empty.");
  });
  /** There is no tool that empties a cart, so each dish is taken out. If one fails, the cart shown is still the server's. */
  const clear = () => void mutate(async () => {
    try { for (const i of cart?.items ?? []) cartChanged(await tool<CartView>("add_to_cart", { dish_id: i.dish_id, quantity: 0, mode: "set" })); setSaid("Your cart is empty."); } catch (e) { await refreshCart(); throw e; }
  });
  const review = () => void mutate(async () => setPreview(await tool<PreviewView>("preview_order")));
  const placed = (o: OrderView) => { setPreview(null); setOrder(o); setSaid(`Order placed with ${o.restaurant.name}.`); void refreshCart(); };
  const stale = (message: string) => { setPreview(null); setError(message); void refreshCart(); };

  /** What Genie's tools did shows up here as well. */
  const onEvent = (e: StreamEvent) => {
    if (e.type !== "tool_end" || !e.ok) return;
    if (e.name === "add_to_cart") cartChanged(e.data as CartView);
    if (e.name === "view_cart") setCart(e.data as CartView);
    if (e.name === "preview_order") { setPreview(e.data as PreviewView); setOrder((o) => (o && isActive(o) ? o : null)); }
    if (e.name === "place_order") placed(e.data as OrderView);
    if (e.name === "track_order" || e.name === "cancel_order") setOrder(e.data as OrderView);
  };
  return {
    cart, preview, order, busy, error, swap, said, refresh, refreshCart, add, setQuantity, clear, review, placed, stale, onEvent,
    dropPreview: () => setPreview(null), dropSwap: () => setSwap(null), dropOrder: () => setOrder(null), updateOrder: (o: OrderView) => setOrder((now) => newerOrder(now, o)),
  };
}
export type Ordering = ReturnType<typeof useOrdering>;
