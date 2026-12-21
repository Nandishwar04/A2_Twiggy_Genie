"use client";
import { useState } from "react";
import type { DishView, SearchResult } from "@twiggy/shared";
import { errorText, rupees, tool } from "@/lib/client";
import { DietMark, Notice } from "./ui";

export type AddDish = (dish: DishView, applied: SearchResult["applied"]) => Promise<void>;
const SPICE = ["Not spicy", "Mild", "Medium spicy", "Hot"];

function DishRow({ dish, applied, onAdd, open }: { open: boolean; dish: DishView; applied: SearchResult["applied"]; onAdd: AddDish }) {
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex items-start gap-2.5 py-2.5">
      <DietMark diet={dish.diet} />
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug font-semibold">{dish.name}</p>
        <p className="mt-0.5 text-xs text-soft">
          {[dish.spice_level !== null && SPICE[dish.spice_level], `${dish.eta_minutes} min`, dish.allergen_status !== "KNOWN" ? "Allergens not confirmed" : dish.allergens.length ? `Contains ${dish.allergens.map((a) => a.replace("_", " ")).join(", ")}` : null].filter(Boolean).join(", ")}
        </p>
      </div>
      <span className="text-sm font-semibold tabular-nums">{rupees(dish.price)}</span>
      <button type="button" disabled={busy || !open} aria-label={`Add ${dish.name}`} onClick={async () => { setBusy(true); try { await onAdd(dish, applied); } finally { setBusy(false); } }}
        className="rounded-md border border-leaf px-2.5 py-1 text-xs font-bold text-leaf hover:bg-leaf hover:text-white disabled:opacity-50">{busy ? "…" : "Add"}</button>
    </li>
  );
}

export function Results({ data, onAdd, wide }: { data: SearchResult; onAdd: AddDish; wide?: boolean }) {
  if (!data.results.length) return null;
  return (
    <div className={wide ? "grid gap-3 md:grid-cols-2" : "-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2"}>
      {data.results.map((r) => (
        <section key={r.restaurant_id} className={`panel p-3.5 ${wide ? "" : "w-[19.5rem] shrink-0 snap-start"}`}>
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-bold">{r.name}</h3>
            {r.rating !== null && <span className="text-xs font-semibold tabular-nums" aria-label={`Rated ${r.rating} out of 5`}>★ {r.rating.toFixed(1)}</span>}
          </div>
          <p className="text-xs text-soft">{[r.area, `${r.distance_km} km`, r.delivery_fee ? `${rupees(r.delivery_fee)} delivery` : "Free delivery", !r.is_open && (r.closed_reason === "OUTSIDE_HOURS" && r.open_hours ? `Closed now, open ${r.open_hours}` : "Closed")].filter(Boolean).join(", ")}</p>
          <ul className="mt-1.5 divide-y divide-line">{r.dishes.map((d) => <DishRow key={d.dish_id} open={r.is_open} dish={d} applied={data.applied} onAdd={onAdd} />)}</ul>
        </section>
      ))}
    </div>
  );
}

const REASONS: Record<string, string> = {
  diet: "don't suit your diet", diet_unknown: "have no diet information", allergen: "contain something you avoid", allergen_unknown: "have unconfirmed allergens",
  over_budget: "are over budget", over_max_price: "cost too much", too_slow: "arrive too late", restaurant_closed: "are from closed restaurants", spice: "have a different spice level",
};
export function Browse({ onAdd }: { onAdd: AddDish }) {
  const [form, setForm] = useState({ query: "", max_total: "", max_eta_minutes: "", spicy: false, sort: "relevance" });
  const [data, setData] = useState<SearchResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto w-full max-w-4xl flex-1 overflow-y-auto px-4 py-5">
      <form className="panel grid grid-cols-2 gap-3 p-4 sm:grid-cols-[1fr_7rem_7rem_9rem]" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try {
          setData(await tool<SearchResult>("search_restaurants", {
            ...(form.query ? { query: form.query } : {}), ...(Number(form.max_total) ? { max_total: Number(form.max_total) } : {}),
            ...(Number(form.max_eta_minutes) ? { max_eta_minutes: Number(form.max_eta_minutes) } : {}), ...(form.spicy ? { min_spice: 2 } : {}), sort: form.sort, limit: 30,
          }));
        } catch (x) { setError(errorText(x)); } finally { setBusy(false); }
      }}>
        <label className="col-span-2 text-xs font-semibold sm:col-span-1">Dish, cuisine or restaurant<input className="field mt-1 font-normal" value={form.query} onChange={(e) => setForm({ ...form, query: e.target.value })} /></label>
        <label className="text-xs font-semibold">Up to (₹)<input className="field mt-1 font-normal" inputMode="numeric" value={form.max_total} onChange={(e) => setForm({ ...form, max_total: e.target.value })} /></label>
        <label className="text-xs font-semibold">Within (min)<input className="field mt-1 font-normal" inputMode="numeric" value={form.max_eta_minutes} onChange={(e) => setForm({ ...form, max_eta_minutes: e.target.value })} /></label>
        <label className="text-xs font-semibold">Sort by<select className="field mt-1 font-normal" value={form.sort} onChange={(e) => setForm({ ...form, sort: e.target.value })}><option value="relevance">Best match</option><option value="price">Price</option><option value="eta">Fastest</option><option value="rating">Rating</option></select></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-leaf" checked={form.spicy} onChange={(e) => setForm({ ...form, spicy: e.target.checked })} />Spicy only</label>
        <button className="btn btn-primary col-start-2 sm:col-start-4" disabled={busy}>{busy ? "Searching…" : "Search"}</button>
      </form>
      <div className="mt-4 space-y-3" aria-live="polite">
        {error && <Notice>{error}</Notice>}
        {data && (
          <p className="text-sm text-soft">
            {data.results.length ? `${data.total_matching_dishes} dishes you can order in ${data.city}.` : `Nothing in ${data.city} matches. Try fewer words or a higher limit.`}
            {Object.keys(data.excluded).length > 0 && ` Left out: ${Object.entries(data.excluded).map(([k, n]) => `${n} that ${REASONS[k] ?? k}`).join("; ")}.`}
          </p>
        )}
        {data && <Results data={data} onAdd={onAdd} wide />}
        {!data && !error && <p className="py-10 text-center text-soft">Search the menus yourself. Your diet, allergies and budget still apply.</p>}
      </div>
    </div>
  );
}
