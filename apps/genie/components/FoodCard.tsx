"use client";
import { useState } from "react";
import type { CartView, DishView, RestaurantView } from "@twiggy/shared";
import { rupees } from "@/lib/client";
import { splitDish } from "@/lib/food";
import { allergenName, type Applied } from "@/lib/limits";
import { FoodImage } from "./FoodImage";
import { AlertIcon, ClockIcon, PlusIcon, StarIcon } from "./icons";
import { Badge, DietMark, Stepper } from "./ui";

/** Resolves once the server has answered. False if the dish was not added. */
export type AddDish = (dish: DishView, applied: Applied) => Promise<boolean>;
/** What every dish needs in order to be bought. */
export interface Buying { cart: CartView | null; busy: boolean; onAdd: AddDish; onQuantity: (dishId: string, quantity: number) => void }

const SPICE = ["Not spicy", "Mild", "Medium spicy", "Hot"];

/** Says what the menu says, and never that a dish is free of something. */
export function Allergens({ dish }: { dish: Pick<DishView, "allergens" | "allergen_status"> }) {
  if (dish.allergen_status !== "KNOWN") return <p className="flex items-start gap-1.5 text-sm font-bold text-warning"><AlertIcon className="mt-0.5 size-4" />Allergens not confirmed</p>;
  if (!dish.allergens.length) return <p className="text-sm text-muted">No allergens listed by the restaurant</p>;
  return <p className="text-sm font-semibold text-ink">Contains {dish.allergens.map(allergenName).join(", ")}</p>;
}

export function AddControl({ dish, applied, open, buying, className = "" }: { dish: DishView; applied: Applied; open: boolean; buying: Buying; className?: string }) {
  const [adding, setAdding] = useState(false);
  const inCart = buying.cart?.items.find((i) => i.dish_id === dish.dish_id)?.quantity ?? 0;
  if (inCart > 0) return <Stepper name={dish.name} quantity={inCart} busy={buying.busy} tone="brand" onChange={(q) => buying.onQuantity(dish.dish_id, q)} />;
  return (
    <button type="button" disabled={adding || !open} aria-label={open ? `Add ${dish.name}` : `${dish.name} cannot be ordered while the restaurant is closed`} className={`btn btn-primary !rounded-full ${className}`}
      onClick={async () => { setAdding(true); try { await buying.onAdd(dish, applied); } finally { setAdding(false); } }}>
      {open ? <><PlusIcon className="size-4" />{adding ? "Adding…" : "Add"}</> : "Closed"}
    </button>
  );
}

const Facts = ({ dish, open }: { dish: DishView; open: boolean }) => (
  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
    {dish.rating !== null && <span className="inline-flex items-center gap-1 font-bold text-ink"><StarIcon className="size-3.5 text-warning" /><span className="sr-only">Rated </span>{dish.rating.toFixed(1)}</span>}
    {open && <span className="inline-flex items-center gap-1"><ClockIcon className="size-4" />about {dish.eta_minutes} min</span>}
    {dish.spice_level !== null && <span>{SPICE[dish.spice_level]}</span>}
  </p>
);

export function FoodCard({ dish, applied, place, open, budget, buying, onOpen, rail = false, eager }: {
  dish: DishView; applied: Applied; /** Shown where dishes of several restaurants are mixed. */ place?: RestaurantView; open: boolean; budget: number | null; buying: Buying; onOpen?: () => void; rail?: boolean; eager?: boolean;
}) {
  const { base, variant } = splitDish(dish.name);
  return (
    <article className={`group leaf flex flex-col overflow-hidden border border-line bg-surface transition duration-200 hover:-translate-y-0.5 hover:shadow-lift ${rail ? "w-[16.5rem] shrink-0 snap-start" : ""}`}>
      <div className="relative">
        <FoodImage name={dish.name} eager={eager} className={`${rail ? "aspect-[3/2]" : "aspect-[16/10]"} w-full ${open ? "" : "grayscale"}`} sizes={rail ? "264px" : "(min-width: 48rem) 300px, 100vw"} />
        <span className="absolute top-3 left-3 rounded-full bg-plate py-1 pr-2.5 pl-1.5 text-[0.8125rem] leading-5 font-bold text-on-accent"><DietMark diet={dish.diet} named /></span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 text-card font-bold">{base}{variant && <Badge>{variant}</Badge>}</h3>
          {place && (onOpen ? <button type="button" onClick={onOpen} aria-label={`${place.name} menu`} className="-my-1 inline-flex min-h-11 items-center text-left text-sm font-semibold text-primary underline-offset-4 hover:underline">{place.name}</button> : <p className="text-sm text-muted">{place.name}</p>)}
        </div>
        <Facts dish={dish} open={open} />
        <Allergens dish={dish} />
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <div><p className="text-price font-bold tabular-nums">{rupees(dish.price)}</p>{budget !== null && dish.estimated_total > budget && <p className="text-[0.8125rem] font-semibold text-warning">Over your {rupees(budget)} budget</p>}</div>
          <AddControl dish={dish} applied={applied} open={open} buying={buying} />
        </div>
      </div>
    </article>
  );
}

/** The same facts in one line, for search results inside the conversation. */
export function FoodRow({ dish, applied, open, buying }: { dish: DishView; applied: Applied; open: boolean; buying: Buying }) {
  const { base, variant } = splitDish(dish.name);
  return (
    <li className="flex items-start gap-3 py-3">
      <FoodImage name={dish.name} quiet className="size-14 rounded-control" sizes="56px" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-start gap-1.5 text-[0.9375rem] leading-snug font-bold"><DietMark diet={dish.diet} /><span>{base}{variant && ` (${variant})`}</span></p>
        <Allergens dish={dish} />
        <Facts dish={dish} open={open} />
        <div className="flex items-center justify-between gap-2 pt-1"><span className="font-bold tabular-nums">{rupees(dish.price)}</span><AddControl dish={dish} applied={applied} open={open} buying={buying} /></div>
      </div>
    </li>
  );
}
