"use client";
import { useState, type ReactNode } from "react";
import type { RestaurantView, UserView } from "@twiggy/shared";
import { nextOpening } from "@/lib/hours";
import { DIET_NAMES, allergenName, stricterDiets, type Applied } from "@/lib/limits";
import { rupees } from "@/lib/client";
import { NO_FILTERS, isFiltered, type Discovery, type Filters } from "@/lib/useDiscovery";
import { FoodCard, type Buying } from "./FoodCard";
import { FoodArt } from "./FoodImage";
import { GenieFace, SearchIcon, ShieldIcon, SlidersIcon } from "./icons";
import { RestaurantCard } from "./RestaurantCard";
import { Chip, Empty, Notice, Skeleton } from "./ui";

const REASONS: Record<string, string> = {
  diet: "don’t suit your diet", diet_unknown: "have no diet information", allergen: "contain something you avoid", allergen_unknown: "have unconfirmed allergens",
  over_budget: "are over budget", over_max_price: "cost too much", too_slow: "arrive too late", restaurant_closed: "are from closed restaurants", spice: "have a different spice level",
};
export function LeftOut({ excluded }: { excluded: Record<string, number> }) {
  const all = Object.entries(excluded);
  if (!all.length) return null;
  return (
    <details className="text-sm text-muted">
      <summary className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4 hover:text-ink">Why some dishes are left out</summary>
      <ul className="list-disc space-y-0.5 pl-5">{all.map(([k, n]) => <li key={k}>{n} {n === 1 ? "dish" : "dishes"} that {REASONS[k] ?? k}</li>)}</ul>
    </details>
  );
}

/** Rules from the profile. Shown as fixed, because no filter can loosen them. */
export const Rules = ({ user, extra = [], onProfile }: { user: UserView; extra?: string[]; onProfile: () => void }) => (
  <button type="button" onClick={onProfile} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-control bg-tint px-3.5 py-2 text-left text-sm font-semibold text-on-tint hover:underline">
    <ShieldIcon /><span>Always applied: {[DIET_NAMES[user.diet], ...(user.allergens.length ? [`no ${user.allergens.map(allergenName).join(", ")}`] : []), ...extra].join("; ")}</span>
  </button>
);

const Section = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => (
  <section aria-label={title} className="mt-7">
    <div className="mb-3"><h2 className="text-h2 font-bold">{title}</h2>{note && <p className="mt-0.5 text-[0.9375rem] text-muted">{note}</p>}</div>
    {children}
  </section>
);
const GRID = "grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-3";
const RAIL = "rail -mx-4 px-4 pb-4 md:-mx-6 md:px-6";

function Hero({ d, onAsk, genie }: { d: Discovery; onAsk: (text: string) => void; genie: boolean }) {
  const { filters: f } = d;
  return (
    <div className="relative overflow-hidden rounded-sheet rounded-br-lg bg-hero px-5 py-5 text-on-hero @2xl:px-9 @2xl:py-7">
      <div aria-hidden="true" className="absolute -top-20 -right-16 size-44 rounded-full bg-papaya @max-[22rem]:-top-24 @max-[22rem]:-right-28 @2xl:-top-28 @2xl:-right-14 @2xl:size-80" />
      <div aria-hidden="true" className="absolute top-20 right-56 hidden size-16 rounded-[60%_10%_60%_60%] bg-lime @2xl:block" />
      <div aria-hidden="true" className="absolute -top-1 -right-2 w-20 rotate-6 @max-[22rem]:w-14 @2xl:-top-2 @2xl:right-6 @2xl:w-44"><FoodArt shape="noodles" /></div>
      <div className="relative">
        <h1 className="display max-w-[11ch] text-display @2xl:text-[3.5rem]">Hungry looks good on you.</h1>
        <form role="search" className="mt-4 flex max-w-2xl gap-2 rounded-[1.25rem] bg-surface p-1.5 text-ink focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-lime" onSubmit={(e) => { e.preventDefault(); void d.search(f); }}>
          <label className="flex min-w-0 flex-1 items-center gap-2 pl-3"><SearchIcon className="size-5 text-muted" /><span className="sr-only">Dish, cuisine or restaurant</span>
            <input type="search" enterKeyHint="search" maxLength={200} placeholder="Dosa, biryani, a restaurant…" className="min-h-11 w-full min-w-0 bg-transparent text-base outline-none" value={f.query} onChange={(e) => d.setFilters({ ...f, query: e.target.value })} /></label>
          <button className="btn btn-primary btn-lg !rounded-[1rem]" disabled={d.busy}>Search</button>
        </form>
        {genie && <button type="button" onClick={() => onAsk(f.query.trim())} className="mt-2 -ml-1 inline-flex min-h-11 items-center gap-2 rounded-full px-1 text-left text-[0.9375rem] font-semibold underline-offset-4 outline-on-hero hover:underline"><GenieFace />Can’t decide? Ask Genie</button>}
      </div>
    </div>
  );
}

function FilterBar({ d, user, onProfile }: { d: Discovery; user: UserView; onProfile: () => void }) {
  const { filters: f } = d;
  const [more, setMore] = useState(false);
  const set = (p: Partial<Filters>) => void d.search({ ...f, ...p });
  return (
    <div className="mt-3 space-y-2">
      {d.cuisines.length > 0 && <div role="group" aria-label="Cuisines" className={RAIL.replace("pb-4", "py-1")}>{d.cuisines.map((c) => <Chip key={c} on={f.cuisine === c} onClick={() => set({ cuisine: f.cuisine === c ? "" : c })}>{c}</Chip>)}</div>}
      <div role="group" aria-label="Filters" className={RAIL.replace("pb-4", "py-1")}>
        <button type="button" aria-expanded={more} aria-controls="more-filters" onClick={() => setMore(!more)} className="btn btn-quiet shrink-0 !rounded-full"><SlidersIcon />Sort, price and time</button>
        {stricterDiets(user.diet).map((x) => <Chip key={x} on={f.diet === x} onClick={() => set({ diet: f.diet === x ? "" : x })}>{DIET_NAMES[x]} only</Chip>)}
        <Chip on={f.spicy} onClick={() => set({ spicy: !f.spicy })}>Spicy</Chip>
        <Chip on={f.top} onClick={() => set({ top: !f.top })}>Restaurants rated 4+</Chip>
        {isFiltered(f) && <button type="button" className="link shrink-0 px-2 text-sm" onClick={() => void d.search(NO_FILTERS)}>Reset</button>}
      </div>
      {more && (
        <form id="more-filters" aria-label="Sort, price and time" className="panel grid gap-3 p-4 @xl:grid-cols-[1fr_1fr_1fr_auto] @xl:items-end" onSubmit={(e) => { e.preventDefault(); void d.search(f); }}>
          <label className="text-sm font-bold">Sort by<select className="field mt-1 font-normal" value={f.sort} onChange={(e) => set({ sort: e.target.value as Filters["sort"] })}><option value="relevance">Best match</option><option value="price">Price</option><option value="eta">Fastest</option><option value="rating">Rating</option></select></label>
          <label className="text-sm font-bold">Most for one, delivered (₹)<input className="field mt-1 font-normal" inputMode="numeric" placeholder={user.budget === null ? "No limit" : String(user.budget)} value={f.max_total} onChange={(e) => d.setFilters({ ...f, max_total: e.target.value })} /></label>
          <label className="text-sm font-bold">Within (minutes)<input className="field mt-1 font-normal" inputMode="numeric" placeholder="Any time" value={f.max_eta_minutes} onChange={(e) => d.setFilters({ ...f, max_eta_minutes: e.target.value })} /></label>
          <button className="btn btn-primary btn-lg" disabled={d.busy}>Apply</button>
        </form>
      )}
      <Rules user={user} extra={user.budget !== null && !(Number(f.max_total) > 0) ? [`up to ${rupees(user.budget)} for one`] : []} onProfile={onProfile} />
    </div>
  );
}

const Loading = () => (
  <div className="mt-9">
    <p className="sr-only" role="status">Finding food near you</p>
    <Skeleton className="mb-4 h-7 w-48" />
    <div className={GRID}>{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="panel overflow-hidden"><Skeleton className="aspect-[4/3] !rounded-none" /><div className="space-y-2.5 p-4"><Skeleton className="h-5 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-11 w-full" /></div></div>)}</div>
  </div>
);

export function Discover({ d, user, buying, genie, onOpen, onAsk, onProfile }: {
  d: Discovery; user: UserView; buying: Buying; /** Whether there is a model to ask. */ genie: boolean; onOpen: (place: RestaurantView, applied: Applied) => void; onAsk: (text: string) => void; onProfile: () => void;
}) {
  const { found, asked, busy, error } = d;
  const applied = found?.open.applied;
  const places = found?.open.results ?? [];
  const dishes = places.flatMap((place) => place.dishes.map((dish) => ({ dish, place })));
  const searched = isFiltered(asked);
  const top = [...dishes].sort((a, b) => (b.dish.rating ?? 0) - (a.dish.rating ?? 0)).slice(0, 8);
  const fast = dishes.filter((x) => !top.includes(x)).sort((a, b) => a.dish.eta_minutes - b.dish.eta_minutes).slice(0, 8);
  const opening = found ? nextOpening(found.closed, new Date()) : null;
  const more = found ? found.open.total_matching_dishes - dishes.length : 0;
  const cards = (list: typeof dishes, rail: boolean) => list.map(({ dish, place }, i) => <FoodCard key={dish.dish_id} dish={dish} place={place} applied={applied!} open={place.is_open} budget={user.budget} buying={buying} rail={rail} eager={i < 3} onOpen={() => onOpen(place, applied!)} />);
  const placeCards = (list: NonNullable<typeof found>["closed"]) => <div className={GRID}>{list.map((r) => <RestaurantCard key={r.restaurant_id} place={r} dish={r.dishes[0]?.name} onOpen={() => onOpen(r, applied!)} />)}</div>;
  const counted = `${dishes.length} ${dishes.length === 1 ? "dish" : "dishes"} from ${places.length} ${places.length === 1 ? "restaurant" : "restaurants"}`;
  return (
    <div className="@container mx-auto w-full max-w-6xl px-4 py-4 md:px-6 md:py-6">
      <Hero d={d} onAsk={onAsk} genie={genie} />
      <FilterBar d={d} user={user} onProfile={onProfile} />
      {busy ? <Loading /> : error ? (
        <div className="mt-9 space-y-3"><Notice>{error}</Notice><button type="button" className="btn btn-quiet" onClick={() => void d.search(asked)}>Load again</button></div>
      ) : found && applied && (
        <>
          <p role="status" className="sr-only">{dishes.length ? `Showing ${counted}` : "Nothing found that can be ordered now"}</p>
          {!dishes.length && (found.closed.length ? (
            <div className="leaf mt-9 bg-sunken"><Empty art={<FoodArt shape="drink" />} title={searched ? "Only closed kitchens have this" : "The kitchens are resting"}>
              {opening ? `The next one opens at ${opening}. ` : ""}You can look through the menus below, and order once they open.</Empty></div>
          ) : (
            <div className="leaf mt-9 bg-sunken"><Empty art={<FoodArt shape="curry" />} title={`Nothing in ${found.open.city} matches`} action={searched ? <button type="button" className="btn btn-primary" onClick={() => void d.search(NO_FILTERS)}>Show everything</button> : <button type="button" className="btn btn-quiet" onClick={onProfile}>Check your profile</button>}>
              {searched ? "Try fewer words, or a higher price or time limit." : "Your diet, allergies and budget leave nothing to show here."}</Empty></div>
          ))}
          {dishes.length > 0 && (searched ? (
            <Section title="Dishes" note={more > 0 ? `Showing ${counted}. ${more} more match: narrow the search to see them.` : `Showing ${counted}.`}><div className={GRID}>{cards(dishes, false)}</div></Section>
          ) : (
            <>
              <Section title="Top rated, ready to order"><div className={RAIL}>{cards(top, true)}</div></Section>
              {fast.length > 0 && <Section title="Quickest to your door" note="Estimates, not promises"><div className={RAIL}>{cards(fast, true)}</div></Section>}
            </>
          ))}
          {places.length > 0 && <Section title={searched ? "Restaurants that have it" : "Open near you"} note={searched ? undefined : `${places.length} ${places.length === 1 ? "restaurant" : "restaurants"} with something for you. Search by name to find others.`}>{placeCards(places)}</Section>}
          {found.closed.length > 0 && <Section title="Closed right now" note="Have a look at the menu. Ordering starts when they open.">{placeCards(found.closed)}</Section>}
          <div className="mt-6"><LeftOut excluded={found.open.excluded} /><p className="text-sm text-muted">Food pictures are representative and may differ from what arrives. They say nothing about ingredients.</p></div>
        </>
      )}
    </div>
  );
}
