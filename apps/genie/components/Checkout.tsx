"use client";
import { useEffect, useState } from "react";
import type { CartView, OrderView, PreviewView } from "@twiggy/shared";
import { ActionError, errorText, http, rupees, tool } from "@/lib/client";
import { DietMark, Notice } from "./ui";

const Totals = ({ subtotal, fee, total }: { subtotal: number; fee: number; total: number }) => (
  <dl className="space-y-1 border-t border-line pt-3 text-sm tabular-nums">
    <div className="flex justify-between text-soft"><dt>Items</dt><dd>{rupees(subtotal)}</dd></div>
    <div className="flex justify-between text-soft"><dt>Delivery</dt><dd>{fee ? rupees(fee) : "Free"}</dd></div>
    <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{rupees(total)}</dd></div>
  </dl>
);

export function CartPanel({ cart, onQuantity, onPreview, busy, error }: { cart: CartView | null; onQuantity: (id: string, q: number) => void; onPreview: () => void; busy: boolean; error: string }) {
  if (!cart) return <p className="text-sm text-soft">Loading your cart…</p>;
  if (!cart.items.length) return (<><h2 className="text-lg font-bold">Your cart</h2><p className="mt-2 text-sm text-soft">Nothing here yet. Ask Genie for something, or add a dish from the results.</p>{error && <div className="mt-3"><Notice>{error}</Notice></div>}</>);
  const extra = cart.restrictions.allergens;
  const diets = cart.restrictions.diets.filter((d) => d !== "nonveg").map((d) => (d === "veg" ? "vegetarian" : d));
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">Your cart</h2>
        <p className="text-sm text-soft">{cart.restaurant?.name}, about {cart.eta_minutes} min</p>
      </div>
      <ul className="space-y-3">
        {cart.items.map((i) => (
          <li key={i.dish_id} className="flex items-start gap-2.5">
            <DietMark diet={i.diet} />
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-snug font-semibold">{i.name}</p>
              <button type="button" disabled={busy} onClick={() => onQuantity(i.dish_id, 0)} className="text-xs text-soft underline underline-offset-2 hover:text-chilli" aria-label={`Remove ${i.name}`}>Remove</button>
            </div>
            <div className="flex items-center rounded-md border border-line" role="group" aria-label={`Quantity of ${i.name}`}>
              <button type="button" disabled={busy} className="px-2.5 py-1 font-bold hover:bg-mint" aria-label="One fewer" onClick={() => onQuantity(i.dish_id, i.quantity - 1)}>−</button>
              <span className="min-w-5 text-center text-sm font-semibold tabular-nums">{i.quantity}</span>
              <button type="button" disabled={busy || i.quantity >= 20} className="px-2.5 py-1 font-bold hover:bg-mint" aria-label="One more" onClick={() => onQuantity(i.dish_id, i.quantity + 1)}>+</button>
            </div>
            <span className="w-16 text-right text-sm font-semibold tabular-nums">{rupees(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <Totals subtotal={cart.subtotal} fee={cart.delivery_fee} total={cart.total} />
      {cart.issues.map((x) => <Notice key={x.code + x.dish_id}>{x.message}</Notice>)}
      {cart.budget.exceeded && <Notice tone="warn">This is over your {rupees(cart.budget.limit!)} budget. You’ll be asked to approve it.</Notice>}
      {error && <Notice>{error}</Notice>}
      <button type="button" className="btn btn-primary w-full" disabled={busy || cart.issues.length > 0} onClick={onPreview}>Review order</button>
      <p className="text-xs text-soft">Every dish is checked against your {diets.length ? `${diets.join(" and ")} diet` : "profile"}{extra.length ? `, and none lists ${extra.map((a) => a.replace("_", " ")).join(" or ")} as an allergen` : ""}.</p>
    </div>
  );
}

const APPROVALS: Record<string, (total: string) => string> = {
  OVER_BUDGET: (t) => `${t} is over my usual budget, and that’s fine for this order.`,
  HIGH_VALUE: (t) => `This order is above ₹2,000. I approve paying ${t}.`,
};

function useSecondsLeft(iso: string) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [iso]);
  return left;
}

function OrderLines({ p }: { p: PreviewView }) {
  return (
    <>
      <ul className="space-y-2 text-sm">
        {p.items.map((i) => <li key={i.dish_id} className="flex items-start gap-2.5"><DietMark diet={i.diet} /><span className="flex-1">{i.quantity} × {i.name} <span className="text-soft">at {rupees(i.unit_price)} each</span></span><span className="font-semibold tabular-nums">{rupees(i.line_total)}</span></li>)}
      </ul>
      <Totals subtotal={p.subtotal} fee={p.delivery_fee} total={p.total} />
      <dl className="space-y-1 text-sm">
        <div className="flex gap-2"><dt className="w-20 text-soft">Deliver to</dt><dd className="flex-1">{[p.delivery_address.line, p.delivery_address.city].filter(Boolean).join(", ")}</dd></div>
        <div className="flex gap-2"><dt className="w-20 text-soft">Arrives in</dt><dd className="flex-1">about {p.eta_minutes} min</dd></div>
      </dl>
    </>
  );
}

function Approvals({ p, ticked, setTicked }: { p: PreviewView; ticked: string[]; setTicked: (t: string[]) => void }) {
  if (p.approved) return null;
  return (
    <div className="space-y-2 rounded-lg bg-marigold-wash p-3">
      {p.required_approvals.map((a) => (
        <label key={a} className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-leaf" checked={ticked.includes(a)} onChange={(e) => setTicked(e.target.checked ? [...ticked, a] : ticked.filter((x) => x !== a))} />
          {(APPROVALS[a] ?? ((t: string) => `I approve ${t}.`))(rupees(p.total))}
        </label>
      ))}
    </div>
  );
}

/** The order a confirmation already became, for when the answer to an earlier click was lost. */
async function alreadyPlaced(e: unknown): Promise<OrderView | null> {
  const id = e instanceof ActionError && e.code === "CONFIRMATION_CONSUMED" ? e.details?.order_id : undefined;
  return typeof id === "string" ? tool<OrderView>("track_order", { order_id: id }).catch(() => null) : null;
}

export function PreviewCard({ preview: p, onPlaced, onBack, onRefresh, onStale }: { preview: PreviewView; onPlaced: (o: OrderView) => void; onStale: (message: string) => void; onBack: () => void; onRefresh: () => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const left = useSecondsLeft(p.expires_at);
  const ready = p.approved || p.required_approvals.every((a) => ticked.includes(a));
  return (
    <section aria-label="Order preview" className="space-y-4">
      <div><h2 className="text-lg font-bold">Check your order</h2><p className="text-sm text-soft">{p.restaurant.name}</p></div>
      <OrderLines p={p} />
      <Approvals p={p} ticked={ticked} setTicked={setTicked} />
      {error && <Notice>{error}</Notice>}
      {left === 0 ? (
        <button type="button" className="btn btn-primary w-full" onClick={onRefresh}>Preview expired. Check again</button>
      ) : (
        <button type="button" className="btn btn-primary w-full" disabled={busy || !ready} onClick={async () => {
          setBusy(true); setError("");
          try {
            const { data } = await http<{ data: OrderView }>("POST", "/api/confirm", { confirmation_id: p.confirmation_id, total: p.total, acknowledge: p.approved ? [] : ticked });
            onPlaced(data);
          } catch (e) {
            const order = await alreadyPlaced(e);
            if (order) return onPlaced(order);
            if (e instanceof ActionError && e.code === "CONFIRMATION_STALE") return onStale(e.message);
            setError(errorText(e)); setBusy(false);
          }
        }}>{busy ? "Placing your order…" : `Confirm order, ${rupees(p.total)}`}</button>
      )}
      <div className="flex items-center justify-between text-xs text-soft">
        <button type="button" className="font-semibold text-leaf underline underline-offset-2" onClick={onBack}>Change the cart</button>
        {left !== null && left > 0 && <span className="tabular-nums">Price held for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>}
      </div>
    </section>
  );
}

export function ApproveOnly({ preview: p }: { preview: PreviewView }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [state, setState] = useState<"idle" | "busy" | "done">(p.approved ? "done" : "idle");
  const [error, setError] = useState("");
  return (
    <div className="panel space-y-4 p-5">
      <h2 className="text-lg font-bold">{p.restaurant.name}</h2>
      <OrderLines p={p} />
      {state === "done" ? <p className="rounded-lg bg-mint px-3 py-2 text-sm">Approved. Go back to your assistant and tell it to place the order.</p> : (
        <>
          <Approvals p={p} ticked={ticked} setTicked={setTicked} />
          {error && <Notice>{error}</Notice>}
          <button type="button" className="btn btn-primary w-full" disabled={state === "busy" || !p.required_approvals.every((a) => ticked.includes(a))} onClick={async () => {
            setState("busy"); setError("");
            try { await http("POST", "/api/confirm", { confirmation_id: p.confirmation_id, total: p.total, acknowledge: ticked, place: false }); setState("done"); } catch (e) { setError(errorText(e)); setState("idle"); }
          }}>Approve {rupees(p.total)}</button>
        </>
      )}
    </div>
  );
}

const STEPS = [["PLACED", "Order placed"], ["ACCEPTED", "Accepted by the restaurant"], ["PREPARING", "Being prepared"], ["OUT_FOR_DELIVERY", "Out for delivery"], ["DELIVERED", "Delivered"]] as const;
export const isActive = (o: OrderView) => o.status !== "DELIVERED" && o.status !== "CANCELLED";

export function OrderPanel({ order: o, onUpdate, onDismiss }: { order: OrderView; onUpdate: (o: OrderView) => void; onDismiss: () => void }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const at = STEPS.findIndex(([s]) => s === o.status);
  const time = (s: string) => o.timeline.find((t) => t.status === s)?.at;
  return (
    <section aria-label="Order tracking" className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">{o.status === "CANCELLED" ? "Order cancelled" : o.status === "DELIVERED" ? "Delivered. Enjoy!" : o.status === "OUT_FOR_DELIVERY" ? "On its way" : "Order in progress"}</h2>
        <p className="text-sm text-soft">{o.restaurant.name}, {rupees(o.total)}{isActive(o) && `, expected by ${new Date(o.estimated_delivery_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`}</p>
      </div>
      {o.status !== "CANCELLED" && (
        <ol aria-live="polite">
          {STEPS.map(([s, label], i) => (
            <li key={s} aria-current={i === at ? "step" : undefined} className="relative flex gap-3 pb-4 last:pb-0">
              {i < STEPS.length - 1 && <span className={`absolute top-4 left-[7px] h-full w-0.5 ${i < at ? "bg-leaf" : "bg-line"}`} />}
              <span className={`relative mt-0.5 size-4 shrink-0 rounded-full border-2 ${i < at || o.status === "DELIVERED" ? "border-leaf bg-leaf" : i === at ? "border-leaf bg-marigold" : "border-line bg-card"}`} />
              <span className={`flex-1 text-sm ${i === at ? "font-bold" : i > at ? "text-soft" : ""}`}>{label}</span>
              {time(s) && <time className="text-xs text-soft tabular-nums">{new Date(time(s)!).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</time>}
            </li>
          ))}
        </ol>
      )}
      <ul className="border-t border-line pt-3 text-sm text-soft">{o.items.map((i) => <li key={i.dish_id}>{i.quantity} × {i.name}</li>)}</ul>
      {error && <Notice>{error}</Notice>}
      {o.cancellable && !asking && <button type="button" className="btn btn-quiet w-full" onClick={() => setAsking(true)}>Cancel order</button>}
      {o.cancellable && asking && (
        <div className="space-y-2">
          <p className="text-sm">Cancel this order? The restaurant hasn’t started cooking.</p>
          <div className="flex gap-2">
            <button type="button" className="btn flex-1 bg-chilli text-white" onClick={async () => { try { onUpdate(await tool<OrderView>("cancel_order", { order_id: o.order_id })); } catch (e) { setError(errorText(e)); } setAsking(false); }}>Cancel order</button>
            <button type="button" className="btn btn-quiet flex-1" onClick={() => setAsking(false)}>Keep it</button>
          </div>
        </div>
      )}
      {!isActive(o) && <button type="button" className="btn btn-quiet w-full" onClick={onDismiss}>Start a new order</button>}
    </section>
  );
}
