"use client";
import { useEffect, useState } from "react";
import type { OrderView, PreviewView } from "@twiggy/shared";
import { ActionError, errorText, http, rupees, tool } from "@/lib/client";
import { Totals } from "./Cart";
import { DietMark, Notice } from "./ui";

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

/** Exactly what is being agreed to, laid out like a receipt. */
function Receipt({ p }: { p: PreviewView }) {
  return (
    <div className="space-y-4 rounded-control border border-control bg-canvas p-4">
      <ul className="space-y-3 text-[0.9375rem]">
        {p.items.map((i) => <li key={i.dish_id} className="flex items-start gap-2.5"><DietMark diet={i.diet} /><span className="min-w-0 flex-1"><span className="font-bold">{i.quantity} × {i.name}</span> <span className="block text-sm text-muted">at {rupees(i.unit_price)} each</span></span><span className="font-bold tabular-nums">{rupees(i.line_total)}</span></li>)}
      </ul>
      <Totals subtotal={p.subtotal} fee={p.delivery_fee} total={p.total} />
      <dl className="space-y-1.5 border-t-2 border-dashed border-line pt-4 text-[0.9375rem]">
        <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted">Deliver to</dt><dd className="min-w-0 flex-1 font-semibold break-words">{[p.delivery_address.line, p.delivery_address.city].filter(Boolean).join(", ")}</dd></div>
        <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted">Estimate</dt><dd className="flex-1 font-semibold">about {p.eta_minutes} min</dd></div>
      </dl>
    </div>
  );
}

function Approvals({ p, ticked, setTicked }: { p: PreviewView; ticked: string[]; setTicked: (t: string[]) => void }) {
  if (p.approved || !p.required_approvals.length) return null;
  return (
    <fieldset className="rounded-control bg-warning-wash p-3">
      <legend className="sr-only">Needed before you can confirm</legend>
      {p.required_approvals.map((a) => (
        <label key={a} className="flex min-h-11 items-center gap-3 py-1 text-[0.9375rem] font-semibold">
          <input type="checkbox" className="size-6 shrink-0 accent-primary" checked={ticked.includes(a)} onChange={(e) => setTicked(e.target.checked ? [...ticked, a] : ticked.filter((x) => x !== a))} />
          <span>{(APPROVALS[a] ?? ((t: string) => `I approve ${t}.`))(rupees(p.total))}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** The order a confirmation already became, for when the answer to an earlier click was lost. */
async function alreadyPlaced(e: unknown): Promise<OrderView | null> {
  const id = e instanceof ActionError && e.code === "CONFIRMATION_CONSUMED" ? e.details?.order_id : undefined;
  return typeof id === "string" ? tool<OrderView>("track_order", { order_id: id }).catch(() => null) : null;
}

/** Give it `key={confirmation_id}`: what was ticked for one preview must never count for another. */
export function PreviewCard({ preview: p, onPlaced, onBack, onRefresh, onStale, titled = true }: { /** Off where a dialog already carries the title. */ titled?: boolean; preview: PreviewView; onPlaced: (o: OrderView) => void; onStale: (message: string) => void; onBack: () => void; onRefresh: () => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const left = useSecondsLeft(p.expires_at);
  const ready = p.approved || p.required_approvals.every((a) => ticked.includes(a));
  return (
    <section aria-label="Order preview" className="space-y-4">
      <div>{titled && <h2 className="text-h2 font-bold">Check your order</h2>}<p className="font-semibold text-muted">{p.restaurant.name}</p></div>
      <Receipt p={p} />
      <Approvals p={p} ticked={ticked} setTicked={setTicked} />
      {error && <Notice>{error}</Notice>}
      {left === 0 ? (
        <button type="button" className="btn btn-primary btn-lg w-full" onClick={onRefresh}>Preview expired. Check again</button>
      ) : (
        <button type="button" className="btn btn-primary btn-lg w-full" disabled={busy || !ready} onClick={async () => {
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
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm text-muted">
        <button type="button" className="link" onClick={onBack}>Change the cart</button>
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
    <div className="space-y-4">
      <h2 className="text-h3 font-bold">{p.restaurant.name}</h2>
      <Receipt p={p} />
      {state === "done" ? <div role="status"><Notice tone="good">Approved. Go back to your assistant and tell it to place the order.</Notice></div> : (
        <>
          <Approvals p={p} ticked={ticked} setTicked={setTicked} />
          {error && <Notice>{error}</Notice>}
          <button type="button" className="btn btn-primary btn-lg w-full" disabled={state === "busy" || !p.required_approvals.every((a) => ticked.includes(a))} onClick={async () => {
            setState("busy"); setError("");
            try { await http("POST", "/api/confirm", { confirmation_id: p.confirmation_id, total: p.total, acknowledge: ticked, place: false }); setState("done"); } catch (e) { setError(errorText(e)); setState("idle"); }
          }}>Approve {rupees(p.total)}</button>
          <p className="text-sm text-muted">This approves the amount only. It does not place the order.</p>
        </>
      )}
    </div>
  );
}
