"use client";
import { useEffect, useMemo, useState } from "react";
import type { MenuView, UserView } from "@twiggy/shared";
import { errorText, tool } from "@/lib/client";
import { DIET_NAMES, allergenName, appliedWith, extraArgs, stricterDiets, type Extra } from "@/lib/limits";
import { LeftOut, Rules } from "./Discover";
import { FoodCard, type Buying } from "./FoodCard";
import { FoodArt, FoodImage } from "./FoodImage";
import { BackIcon, SearchIcon } from "./icons";
import { OpenBadge, PlaceFacts, Rating } from "./RestaurantCard";
import { Chip, Empty, Notice, Skeleton } from "./ui";

const SORTS = { menu: "Menu order", rating: "Rating", price: "Price", eta: "Fastest" };

/** One restaurant's menu, as the server allows it for this person. `extra` was asked for, and goes with everything added from here. */
export function Restaurant({ id, extra, user, buying, onBack, onExtra, onProfile }: { id: string; extra: Extra; user: UserView; buying: Buying; onBack: () => void; onExtra: (e: Extra) => void; onProfile: () => void }) {
  const [answer, setAnswer] = useState<{ key: string; menu?: MenuView; error?: string } | null>(null);
  const [again, setAgain] = useState(0);
  const [words, setWords] = useState("");
  const [spicy, setSpicy] = useState(false);
  const [sort, setSort] = useState<keyof typeof SORTS>("menu");
  const key = JSON.stringify([id, extra, user, again]);
  useEffect(() => {
    let gone = false;
    tool<MenuView>("get_menu", { restaurant_id: id, ...extraArgs(extra) }).then((menu) => { if (!gone) setAnswer({ key, menu }); }, (e) => { if (!gone) setAnswer({ key, error: errorText(e) }); });
    return () => { gone = true; };
    // `key` holds everything that the request depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // An answer to other restrictions is never shown, not even while the right one loads.
  const now = answer?.key === key ? answer : null;
  const menu = now?.menu;
  const applied = useMemo(() => appliedWith(user, extra), [user, extra]);
  const dishes = useMemo(() => {
    const terms = words.toLowerCase().split(/\s+/).filter(Boolean);
    const list = (menu?.dishes ?? []).filter((d) => terms.every((t) => `${d.name} ${d.category ?? ""} ${d.tags.join(" ")}`.toLowerCase().includes(t)) && (!spicy || (d.spice_level ?? 0) >= 2));
    if (sort !== "menu") list.sort((a, b) => (sort === "rating" ? (b.rating ?? 0) - (a.rating ?? 0) : sort === "price" ? a.price - b.price : a.eta_minutes - b.eta_minutes));
    return list;
  }, [menu, words, spicy, sort]);
  // The dataset has no menu sections; other sources may.
  const sections = sort === "menu" && dishes.every((d) => d.category) ? [...new Set(dishes.map((d) => d.category!))] : [null];
  const place = menu?.restaurant;
  const back = <button type="button" onClick={onBack} className="btn btn-quiet !rounded-full"><BackIcon />All food</button>;
  if (!now) return <div className="mx-auto w-full max-w-6xl px-4 py-4 md:px-6"><p role="status" className="sr-only">Loading the menu</p>{back}<Skeleton className="mt-4 h-52 !rounded-sheet" /><div className="mt-6 grid gap-4 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72 !rounded-card" />)}</div></div>;
  if (!menu || !place) return <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-4 md:px-6">{back}<h1 className="text-h1 font-bold">This menu could not be opened</h1><Notice>{now.error}</Notice><button type="button" className="btn btn-primary" onClick={() => setAgain(again + 1)}>Load again</button></div>;
  return (
    <div className="@container mx-auto w-full max-w-6xl px-4 py-4 md:px-6">
      {back}
      <header className="group mt-4 grid overflow-hidden rounded-sheet rounded-br-lg border border-line bg-surface @2xl:grid-cols-[1fr_1.1fr]">
        <FoodImage name={menu.dishes[0]?.name ?? place.name} quiet eager className={`h-44 w-full @2xl:order-2 @2xl:h-full @2xl:min-h-64 ${place.is_open ? "" : "grayscale"}`} sizes="(min-width: 60rem) 560px, 100vw" />
        <div className="space-y-3 p-5 @2xl:p-7">
          <OpenBadge place={place} />
          <h1 tabIndex={-1} className="display text-display break-words outline-none">{place.name}</h1>
          {place.cuisines.length > 0 && <p className="font-semibold">{place.cuisines.join(", ")}</p>}
          <div className="flex flex-wrap items-center gap-3"><Rating value={place.rating} /><PlaceFacts place={place} /></div>
          {place.description && <p className="max-w-prose text-[0.9375rem] text-muted">{place.description}</p>}
          {place.min_order !== null && place.min_order > 0 && <p className="text-sm font-semibold">Minimum order ₹{place.min_order}</p>}
        </div>
      </header>

      <div className="mt-5 space-y-3">
        {!place.is_open && <Notice tone="warn">{place.name} is closed, so nothing can be added to your cart yet.{place.open_hours && ` Its hours are ${place.open_hours}.`}</Notice>}
        {!place.deliverable && <Notice tone="warn">{place.name} does not deliver to {user.city}.</Notice>}
        <Rules user={user} extra={extra.avoid.length ? [`and for this order, no ${extra.avoid.map(allergenName).join(", ")}`] : []} onProfile={onProfile} />
        <div className="flex flex-wrap gap-2">
          <label className="field flex min-w-56 flex-1 items-center gap-2 !py-0 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-primary"><SearchIcon className="size-5 text-muted" /><span className="sr-only">Find on this menu</span><input type="search" placeholder="Find on this menu" className="min-h-11 w-full min-w-0 bg-transparent outline-none" value={words} onChange={(e) => setWords(e.target.value)} /></label>
          <label className="contents"><span className="sr-only">Sort the menu</span><select className="field !w-auto font-semibold" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>{Object.entries(SORTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <div role="group" aria-label="Menu filters" className="flex flex-wrap gap-2">
          {stricterDiets(user.diet).map((x) => <Chip key={x} on={extra.diet === x} onClick={() => onExtra({ ...extra, diet: extra.diet === x ? null : x })}>{DIET_NAMES[x]} only</Chip>)}
          <Chip on={spicy} onClick={() => setSpicy(!spicy)}>Spicy</Chip>
        </div>
        <p role="status" className="text-[0.9375rem] text-muted">Showing {dishes.length} of {menu.total_dishes} dishes on the menu.</p>
      </div>

      {dishes.length ? sections.map((s) => (
        <section key={s ?? "all"} aria-label={s ?? "Menu"} className="mt-6">
          {s && <h2 className="mb-3 text-h2 font-bold">{s}</h2>}
          <div className="grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-3">{dishes.filter((d) => s === null || d.category === s).map((d, i) => <FoodCard key={d.dish_id} dish={d} applied={applied} open={place.is_open && place.deliverable} budget={user.budget} buying={buying} eager={i < 2} />)}</div>
        </section>
      )) : <div className="leaf mt-6 bg-sunken"><Empty art={<FoodArt shape="thali" />} title={menu.dishes.length ? "No dish matches that" : "Nothing here fits your profile"}>{menu.dishes.length ? "Try another word or fewer filters." : "This restaurant has no dish that your diet and allergies allow."}</Empty></div>}
      <div className="mt-6"><LeftOut excluded={menu.excluded} /><p className="text-sm text-muted">Food pictures are representative and say nothing about ingredients. Allergens are as the restaurant lists them.</p></div>
    </div>
  );
}
