"use client";
import { useState } from "react";
import type { OrderView } from "@twiggy/shared";
import { errorText, rupees, tool } from "@/lib/client";
import type { Shape } from "@/lib/food";
import { isActive } from "@/lib/sync";
import { Totals } from "./Cart";
import { FoodArt } from "./FoodImage";
import { CheckIcon } from "./icons";
import { Notice } from "./ui";

const STEPS = [["PLACED", "Order placed"], ["ACCEPTED", "Accepted by the restaurant"], ["PREPARING", "Being prepared"], ["OUT_FOR_DELIVERY", "Out for delivery"], ["DELIVERED", "Delivered"]] as const;
const ART: Record<OrderView["status"], Shape> = { PLACED: "drink", ACCEPTED: "salad", PREPARING: "noodles", OUT_FOR_DELIVERY: "bun", DELIVERED: "thali", CANCELLED: "curry" };
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/** `full` is the order's own page; otherwise it sits where the cart was. Both show only what the server has reported. */
export function OrderPanel({ order: o, full = false, onUpdate, onDismiss, onOpen }: { order: OrderView; full?: boolean; onUpdate: (o: OrderView) => void; onDismiss: () => void; onOpen?: () => void }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const at = STEPS.findIndex(([s]) => s === o.status);
  const when = (s: string) => o.timeline.find((t) => t.status === s)?.at;
  const Title = full ? "h1" : "h2";
  return (
    <section aria-label="Order tracking" className={full ? "grid gap-6 @3xl:grid-cols-2" : "space-y-4"}>
      <div className="space-y-4">
        <div className={`leaf relative overflow-hidden ${full ? "p-6" : "p-4"} ${o.status === "CANCELLED" ? "bg-sunken text-ink" : "bg-hero text-on-hero"}`}>
          <div aria-hidden="true" className={full ? "absolute -right-4 -bottom-6 w-36" : "absolute -right-3 -bottom-4 w-20"}><FoodArt shape={ART[o.status]} /></div>
          <div className={full ? "relative pr-28" : "relative pr-16"}>
            <Title className={`font-bold ${full ? "display text-display" : "text-h2"}`}>{o.status === "CANCELLED" ? "Order cancelled" : o.status === "DELIVERED" ? "Delivered. Enjoy!" : o.status === "OUT_FOR_DELIVERY" ? "On its way" : "Order in progress"}</Title>
            <p className="mt-1 text-[0.9375rem] font-medium">{o.restaurant.name}, {rupees(o.total)}</p>
            {isActive(o) && <p className="mt-1 text-sm">Estimated around {time(o.estimated_delivery_at)}</p>}
          </div>
        </div>
        {o.status !== "CANCELLED" && (
          <ol aria-live="polite" className="pl-1">
            {STEPS.map(([s, label], i) => {
              const done = i < at || o.status === "DELIVERED"; const now = i === at && !done;
              return (
                <li key={s} aria-current={i === at ? "step" : undefined} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < STEPS.length - 1 && <span aria-hidden="true" className={`absolute top-6 left-[11px] h-full w-0.5 ${i < at ? "bg-primary" : "bg-line"}`} />}
                  <span aria-hidden="true" className={`relative grid size-6 shrink-0 place-items-center rounded-full border-2 ${done ? "border-primary bg-primary text-on-primary" : now ? "border-primary bg-mango" : "border-control bg-surface"}`}>{done && <CheckIcon className="size-3.5" />}</span>
                  <span className={`flex-1 text-[0.9375rem] leading-6 ${i === at ? "font-bold" : i > at ? "text-muted" : ""}`}>{label}</span>
                  {when(s) && <time dateTime={when(s)} className="text-sm leading-6 text-muted tabular-nums">{time(when(s)!)}</time>}
                </li>
              );
            })}
          </ol>
        )}
      </div>
      <div className="space-y-4">
        <div className={full ? "panel space-y-4 p-5" : "border-t border-line pt-3"}>
          {full && <h2 className="text-h3 font-bold">What you ordered</h2>}
          <ul className="space-y-1 text-[0.9375rem]">{o.items.map((i) => <li key={i.dish_id} className="flex justify-between gap-3"><span>{i.quantity} × {i.name}</span>{full && <span className="font-semibold tabular-nums">{rupees(i.line_total)}</span>}</li>)}</ul>
          {full && <><Totals subtotal={o.subtotal} fee={o.delivery_fee} total={o.total} /><p className="text-[0.9375rem]"><span className="text-muted">Deliver to </span>{[o.delivery_address.line, o.delivery_address.city].filter(Boolean).join(", ")}</p></>}
        </div>
        {error && <Notice>{error}</Notice>}
        {onOpen && <button type="button" className="btn btn-quiet w-full" onClick={onOpen}>View full order</button>}
        {o.cancellable && !asking && <button type="button" className="btn btn-quiet w-full" onClick={() => setAsking(true)}>Cancel order</button>}
        {o.cancellable && asking && (
          <div className="space-y-2">
            <p className="text-[0.9375rem] font-semibold">Cancel this order? The restaurant hasn’t started cooking.</p>
            <div className="flex gap-2">
              <button type="button" autoFocus className="btn btn-danger flex-1" onClick={async () => { try { onUpdate(await tool<OrderView>("cancel_order", { order_id: o.order_id })); } catch (e) { setError(errorText(e)); } setAsking(false); }}>Cancel order</button>
              <button type="button" className="btn btn-quiet flex-1" onClick={() => setAsking(false)}>Keep it</button>
            </div>
          </div>
        )}
        {!isActive(o) && <button type="button" className="btn btn-primary w-full" onClick={onDismiss}>Start a new order</button>}
      </div>
    </section>
  );
}
