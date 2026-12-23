"use client";
import { useState } from "react";
import type { CartView } from "@twiggy/shared";
import { rupees } from "@/lib/client";
import { DIET_NAMES, allergenName } from "@/lib/limits";
import { FoodArt, FoodImage } from "./FoodImage";
import { DietMark, Empty, Notice, Skeleton, Stepper } from "./ui";

export const Totals = ({ subtotal, fee, total }: { subtotal: number; fee: number; total: number }) => (
  <dl className="space-y-1.5 border-t-2 border-dashed border-line pt-4 text-[0.9375rem] tabular-nums">
    <div className="flex justify-between text-muted"><dt>Items</dt><dd>{rupees(subtotal)}</dd></div>
    <div className="flex justify-between text-muted"><dt>Delivery</dt><dd>{fee ? rupees(fee) : "Free"}</dd></div>
    <div className="flex justify-between text-h3 font-bold"><dt>Total</dt><dd>{rupees(total)}</dd></div>
  </dl>
);

export function CartPanel({ cart, busy, onQuantity, onClear, onReview, onOpen, titled = true }: { /** Off where a dialog already carries the title. */ titled?: boolean; cart: CartView | null; busy: boolean; onQuantity: (id: string, q: number) => void; onClear: () => void; onReview: () => void; onOpen: (restaurantId: string) => void }) {
  const [asking, setAsking] = useState(false);
  if (!cart) return <div className="space-y-3"><p className="text-sm text-muted">Loading your cart…</p><Skeleton className="h-16" /><Skeleton className="h-16" /></div>;
  if (!cart.items.length) return <>{titled && <h2 className="text-h2 font-bold">Your cart</h2>}<Empty art={<FoodArt shape="bun" />} title="Nothing here yet">Add a dish that looks good, or ask Genie to pick one.</Empty></>;
  const extra = cart.restrictions.allergens;
  const diets = cart.restrictions.diets.filter((d) => d !== "nonveg").map((d) => DIET_NAMES[d].toLowerCase());
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {titled && <h2 className="text-h2 font-bold">Your cart</h2>}
          <button type="button" className="link -my-2 text-left text-sm" onClick={() => onOpen(cart.restaurant!.restaurant_id)}>{cart.restaurant?.name}</button>
          <p className="text-sm text-muted">about {cart.eta_minutes} min</p>
        </div>
        {!asking && <button type="button" disabled={busy} className="link text-sm" onClick={() => setAsking(true)}>Clear cart</button>}
      </div>
      {asking && <div role="group" aria-label="Clear cart?" className="rounded-control bg-sunken p-3"><p className="text-sm font-semibold">Take everything out of the cart?</p><div className="mt-2 flex gap-2"><button type="button" autoFocus className="btn btn-danger flex-1" onClick={() => { setAsking(false); onClear(); }}>Empty it</button><button type="button" className="btn btn-quiet flex-1" onClick={() => setAsking(false)}>Keep it</button></div></div>}
      <ul className="divide-y divide-line">
        {cart.items.map((i) => (
          <li key={i.dish_id} className="flex gap-3 py-3 first:pt-0">
            <FoodImage name={i.name} quiet className="size-16 rounded-control" sizes="64px" />
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-2"><DietMark diet={i.diet} /><p className="min-w-0 flex-1 text-[0.9375rem] leading-snug font-bold">{i.name}</p><span className="font-bold tabular-nums">{rupees(i.line_total)}</span></div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <Stepper name={i.name} quantity={i.quantity} busy={busy} onChange={(q) => onQuantity(i.dish_id, q)} />
                <button type="button" disabled={busy} onClick={() => onQuantity(i.dish_id, 0)} className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-muted underline underline-offset-4 hover:text-error" aria-label={`Remove ${i.name}`}>Remove</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Totals subtotal={cart.subtotal} fee={cart.delivery_fee} total={cart.total} />
      {cart.issues.map((x) => <Notice key={x.code + x.dish_id}>{x.message}</Notice>)}
      {cart.budget.exceeded && <Notice tone="warn">This is over your {rupees(cart.budget.limit!)} budget. You’ll be asked to approve it.</Notice>}
      <button type="button" className="btn btn-primary btn-lg w-full" disabled={busy || cart.issues.length > 0} onClick={onReview}>Review order</button>
      <p className="text-sm text-muted">Every dish is checked against your {diets.length ? `${diets.join(" and ")} diet` : "profile"}{extra.length ? `, and none lists ${extra.map(allergenName).join(" or ")} as an allergen` : ""}.</p>
    </div>
  );
}
