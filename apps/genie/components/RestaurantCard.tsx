"use client";
import type { RestaurantView } from "@twiggy/shared";
import { rupees } from "@/lib/client";
import { openingText } from "@/lib/hours";
import { FoodImage } from "./FoodImage";
import { ClockIcon, PinIcon, StarIcon } from "./icons";
import { Badge } from "./ui";

export const Rating = ({ value }: { value: number | null }) => (value === null ? null
  : <span className="inline-flex items-center gap-1 rounded-full bg-lime px-2.5 py-1 text-sm leading-4 font-bold text-on-accent tabular-nums"><StarIcon className="size-3.5" /><span className="sr-only">Rated </span>{value.toFixed(1)}<span className="sr-only"> out of 5</span></span>);
export const OpenBadge = ({ place }: { place: RestaurantView }) => <Badge tone={place.is_open ? "good" : "warn"}><span aria-hidden="true" className="size-2 rounded-full bg-current" />{openingText(place)}</Badge>;

/** Travel time means nothing while the kitchen is closed, so a closed restaurant shows none. */
export const PlaceFacts = ({ place }: { place: RestaurantView }) => (
  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
    {place.is_open && <span className="inline-flex items-center gap-1 font-bold text-ink"><ClockIcon className="size-4" />about {place.eta_minutes} min</span>}
    <span className="inline-flex items-center gap-1"><PinIcon className="size-4" />{[place.area, `${place.distance_km} km`].filter(Boolean).join(", ")}</span>
    <span>{place.delivery_fee ? `${rupees(place.delivery_fee)} delivery` : "Free delivery"}</span>
  </p>
);

/** The whole card opens the menu: its one button is stretched over it. `dish` is one of its own dishes, for the picture. */
export function RestaurantCard({ place, dish, onOpen }: { place: RestaurantView; dish: string | undefined; onOpen: () => void }) {
  return (
    <article className="group leaf relative flex flex-col overflow-hidden border border-line bg-surface transition duration-200 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-primary hover:-translate-y-0.5 hover:shadow-lift">
      <FoodImage name={dish ?? place.name} quiet className={`aspect-[16/9] w-full ${place.is_open ? "" : "opacity-80 grayscale"}`} sizes="(min-width: 48rem) 400px, 100vw" />
      <div className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-card font-bold"><button type="button" onClick={onOpen} className="text-left outline-none after:absolute after:inset-0">{place.name}</button></h3>
          <Rating value={place.rating} />
        </div>
        {place.cuisines.length > 0 && <p className="text-sm font-semibold text-muted">{place.cuisines.join(", ")}</p>}
        <PlaceFacts place={place} />
        <OpenBadge place={place} />
      </div>
    </article>
  );
}
