import { z } from "zod";
import type { Diet, Dish, Prisma, Restaurant, User } from "@twiggy/database";
import {
  AppError, DIETS, closedReason, deliveryDistance, dishViolations, formatHours, isRestaurantOpen, normaliseCity, prepMinutes, toPaise, toRupees, travelMinutes,
  type DishView, type MenuView, type Restrictions, type RestaurantView, type SearchResult,
} from "@twiggy/shared";
import { parseAllergens } from "./auth";
import type { Ctx } from "./context";

const csv = z.string().max(500).transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean));
const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const amount = z.coerce.number().positive().max(100_000);

const filters = {
  query: z.string().max(200).optional(),
  diet: z.enum(DIETS).optional(),
  exclude_allergens: csv.optional(),
  max_price: amount.optional(),
  min_spice: z.coerce.number().int().min(0).max(3).optional(),
  max_spice: z.coerce.number().int().min(0).max(3).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
};
const searchQuery = z.object({
  ...filters,
  cuisine: z.string().max(60).optional(),
  max_total: amount.optional(),
  max_eta_minutes: z.coerce.number().positive().max(300).optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  include_closed: flag.default(false),
  sort: z.enum(["relevance", "price", "eta", "rating"]).default("relevance"),
});
const menuQuery = z.object(filters);

/** Profile restrictions plus anything extra stated for this request. Extras can only tighten. */
export function restrictionsFor(user: User, extra: { diets?: readonly Diet[]; allergens?: readonly string[] } = {}): Restrictions {
  return {
    diets: [...new Set([user.diet, ...(extra.diets ?? [])])],
    allergens: [...new Set([...user.allergens, ...(extra.allergens ?? [])])].sort(),
  };
}

export const closedMessage = (ctx: Ctx, r: Restaurant) =>
  `${r.name} is not accepting orders right now${closedReason(r, ctx.now()) === "OUTSIDE_HOURS" ? `. Its hours are ${formatHours(r)} India time` : ""}`;

export const deliveryFee = (ctx: Ctx, r: Restaurant) => r.deliveryFeePaise ?? ctx.config.defaultDeliveryFeePaise;

export function restaurantView(ctx: Ctx, r: Restaurant, user: User): RestaurantView {
  const d = deliveryDistance(user, r);
  const travel = travelMinutes(d.km);
  const now = ctx.now();
  return {
    restaurant_id: r.id, name: r.name, city: r.city, area: r.area, cuisines: r.cuisines,
    description: r.descriptionFlagged ? null : r.description, description_withheld: r.descriptionFlagged,
    rating: r.rating, is_open: isRestaurantOpen(r, now), open_hours: formatHours(r), closed_reason: closedReason(r, now), deliverable: r.city === user.city,
    distance_km: d.km, distance_source: d.source, travel_minutes: travel, eta_minutes: prepMinutes([], r.avgPrepMinutes) + travel,
    delivery_fee: toRupees(deliveryFee(ctx, r)), min_order: r.minOrderPaise === null ? null : toRupees(r.minOrderPaise),
  };
}

export function dishView(ctx: Ctx, d: Dish, r: Restaurant, travel: number): DishView {
  const prep = prepMinutes([d.prepMinutes], r.avgPrepMinutes);
  return {
    dish_id: d.id, restaurant_id: d.restaurantId, name: d.name,
    description: d.descriptionFlagged ? null : d.description, description_withheld: d.descriptionFlagged,
    category: d.category, tags: d.tags, price: toRupees(d.pricePaise), diet: d.diet, allergens: d.allergens,
    allergen_status: d.allergenStatus, spice_level: d.spiceLevel, rating: d.rating, prep_minutes: prep, eta_minutes: prep + travel,
    estimated_total: toRupees(d.pricePaise + deliveryFee(ctx, r)),
  };
}

const STOPWORDS: ReadonlySet<string> = new Set(("a an the and or for with of in on to me my i im am want need some something anything food dish dishes meal order " +
  "get please under below rupees rs good best nice near nearby from restaurant spicy hot mild").split(" "));

/** Splits free text into searchable terms; "spicy" is lifted out as a spice filter. */
function parseQuery(q: string | undefined) {
  const words: string[] = (q ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const terms = words.filter((w) => !STOPWORDS.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
  return { terms: [...new Set(terms)], spicy: words.includes("spicy") };
}

/** Descriptions are deliberately not searched, so restaurants cannot promote themselves through them. */
function score(terms: string[], d: Dish, r: Restaurant) {
  const has = (text: string, t: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).some((w) => w.startsWith(t));
  let matched = 0;
  let points = 0;
  for (const t of terms) {
    // A match on the dish itself outranks one on its restaurant, so "chicken biryani"
    // does not return every chicken dish from a biryani place.
    const [m, p] = has(d.name, t) ? [1, 5] : has([d.category ?? "", ...d.tags].join(" "), t) ? [1, 2] : has([r.name, ...r.cuisines].join(" "), t) ? [0.5, 3] : [0, 0];
    matched += m;
    points += p;
  }
  return { matched, points };
}

type Filters = { diet?: Diet; exclude_allergens?: string[]; max_price?: number; min_spice?: number; max_spice?: number; query?: string };

function filterDishes(dishes: Dish[], r: Restrictions, f: Filters, excluded: Record<string, number>, spicy: boolean) {
  const minSpice = f.min_spice ?? (spicy ? 2 : undefined);
  const bump = (k: string) => { excluded[k] = (excluded[k] ?? 0) + 1; };
  return dishes.filter((d) => {
    const v = dishViolations(d, r)[0];
    if (v) return bump(v.code.toLowerCase()), false;
    if (f.max_price !== undefined && d.pricePaise > toPaise(f.max_price)) return bump("over_max_price"), false;
    if (minSpice !== undefined && (d.spiceLevel ?? -1) < minSpice) return bump("spice"), false;
    if (f.max_spice !== undefined && (d.spiceLevel ?? 99) > f.max_spice) return bump("spice"), false;
    return true;
  });
}

export async function search(ctx: Ctx, user: User, input: unknown): Promise<SearchResult> {
  const f = searchQuery.parse(input);
  const { terms, spicy } = parseQuery(f.query);
  const restrictions = restrictionsFor(user, { diets: f.diet ? [f.diet] : [], allergens: parseAllergens(f.exclude_allergens ?? []) });
  // The default budget applies unless this request names its own limit.
  const maxTotal = f.max_total !== undefined ? toPaise(f.max_total) : user.budgetPaise;

  const where: Prisma.RestaurantWhereInput = { active: true, city: user.city };
  if (f.cuisine) terms.push(...parseQuery(f.cuisine).terms.filter((t) => !terms.includes(t)));
  if (f.min_rating !== undefined) where.rating = { gte: f.min_rating };
  const restaurants = await ctx.prisma.restaurant.findMany({ where, include: { dishes: { where: { available: true } } } });

  const excluded: Record<string, number> = {};
  const bump = (k: string, n = 1) => { if (n) excluded[k] = (excluded[k] ?? 0) + n; };
  const hits: { view: DishView; restaurant: RestaurantView; matched: number; points: number }[] = [];
  for (const r of restaurants) {
    const rv = restaurantView(ctx, r, user);
    if (!rv.is_open && !f.include_closed) { bump("restaurant_closed", r.dishes.length); continue; }
    for (const d of filterDishes(r.dishes, restrictions, f, excluded, spicy)) {
      const view = dishView(ctx, d, r, rv.travel_minutes);
      if (maxTotal !== null && toPaise(view.estimated_total) > maxTotal) { bump("over_budget"); continue; }
      if (f.max_eta_minutes !== undefined && view.eta_minutes > f.max_eta_minutes) { bump("too_slow"); continue; }
      hits.push({ view, restaurant: rv, ...score(terms, d, r) });
    }
  }
  const best = Math.max(0, ...hits.map((h) => h.matched));
  // Only the best term coverage survives, and a query that matches nothing returns nothing.
  const matching = terms.length ? hits.filter((h) => best > 0 && h.matched === best) : hits;
  const rating = (h: (typeof hits)[number]) => h.view.rating ?? h.restaurant.rating ?? 0;
  const by = {
    price: (a: (typeof hits)[number], b: (typeof hits)[number]) => a.view.estimated_total - b.view.estimated_total,
    eta: (a: (typeof hits)[number], b: (typeof hits)[number]) => a.view.eta_minutes - b.view.eta_minutes,
    rating: (a: (typeof hits)[number], b: (typeof hits)[number]) => rating(b) - rating(a),
    relevance: (a: (typeof hits)[number], b: (typeof hits)[number]) => b.points - a.points,
  };
  matching.sort((a, b) => by[f.sort](a, b) || by.relevance(a, b) || by.rating(a, b) || by.price(a, b) || a.view.dish_id.localeCompare(b.view.dish_id));

  const grouped = new Map<string, SearchResult["results"][number]>();
  let taken = 0;
  for (const h of matching) {
    if (taken >= (f.limit ?? 12)) break;
    const g = grouped.get(h.restaurant.restaurant_id) ?? { ...h.restaurant, dishes: [] };
    if (g.dishes.length >= 4) continue;
    g.dishes.push(h.view);
    grouped.set(h.restaurant.restaurant_id, g);
    taken++;
  }
  return {
    city: user.city, results: [...grouped.values()], total_matching_dishes: matching.length, excluded,
    applied: {
      diets: [...restrictions.diets], exclude_allergens: [...restrictions.allergens],
      max_total: maxTotal === null ? null : toRupees(maxTotal), max_price: f.max_price ?? null, max_eta_minutes: f.max_eta_minutes ?? null,
    },
  };
}

export async function getMenu(ctx: Ctx, user: User, restaurantId: string, input: unknown): Promise<MenuView> {
  const f = menuQuery.parse(input);
  const r = await ctx.prisma.restaurant.findFirst({
    where: { id: restaurantId, active: true },
    include: { dishes: { where: { available: true }, orderBy: [{ category: "asc" }, { name: "asc" }] } },
  });
  if (!r) throw new AppError("NOT_FOUND", "Restaurant not found");
  const { terms, spicy } = parseQuery(f.query);
  const restrictions = restrictionsFor(user, { diets: f.diet ? [f.diet] : [], allergens: parseAllergens(f.exclude_allergens ?? []) });
  const excluded: Record<string, number> = {};
  let dishes = filterDishes(r.dishes, restrictions, f, excluded, spicy);
  if (terms.length) dishes = dishes.filter((d) => score(terms, d, r).matched >= terms.length / 2);
  const rv = restaurantView(ctx, r, user);
  return {
    restaurant: rv, total_dishes: r.dishes.length, excluded,
    dishes: dishes.slice(0, f.limit ?? 60).map((d) => dishView(ctx, d, r, rv.travel_minutes)),
  };
}

export async function getRestaurant(ctx: Ctx, user: User, id: string) {
  const r = await ctx.prisma.restaurant.findFirst({ where: { id, active: true } });
  if (!r) throw new AppError("NOT_FOUND", "Restaurant not found");
  return restaurantView(ctx, r, user);
}

export async function listRestaurants(ctx: Ctx, user: User, input: unknown) {
  const q = z.object({ city: z.string().max(60).optional(), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }).parse(input);
  const where = { active: true, city: q.city ? normaliseCity(q.city) : user.city };
  const [total, rows] = await Promise.all([
    ctx.prisma.restaurant.count({ where }),
    ctx.prisma.restaurant.findMany({ where, orderBy: [{ rating: { sort: "desc", nulls: "last" } }, { id: "asc" }], take: q.limit, skip: q.offset }),
  ]);
  return { total, restaurants: rows.map((r) => restaurantView(ctx, r, user)) };
}
