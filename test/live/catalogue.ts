/** Picks what to order from whatever data is loaded, so that the tests do not depend on one dataset. */
import type { PrismaClient } from "@twiggy/database";
import type { loadDirectory } from "../../scripts/importer";
import { isRestaurantOpen } from "@twiggy/shared";

export interface Pick { id: string; name: string; price: number }
export interface Place { id: string; name: string; menu: Pick[] }
export interface Picks { city: string; a: Place; b: Place; /** Two dishes from A. */ x: Pick; y: Pick; /** One dish from B. */ z: Pick; /** How many of X cost more than ₹2,000. */ many: number }

type Item = { id: string; name: string; pricePaise: number };
type Shop = Parameters<typeof isRestaurantOpen>[0] & { id: string; name: string; city: string; minOrderPaise: number | null; dishes: Item[] };
/** The dish without its size: "Idli Sambar (Combo)" is Idli Sambar. */
export const dishOf = (name: string) => name.replace(/ \([^)]*\)$/, "");

/** Null when nothing suitable is open. */
export async function choose(prisma: PrismaClient, now: Date): Promise<Picks | null> {
  return chooseFrom(await prisma.restaurant.findMany({ where: { active: true, descriptionFlagged: false }, include: { dishes: { where: { available: true }, orderBy: { id: "asc" } } }, orderBy: { id: "asc" } }), now);
}
export function chooseFrom(all: Shop[], now: Date): Picks | null {
  const pick = (d: Item): Pick => ({ id: d.id, name: d.name, price: d.pricePaise / 100 });
  // Names, with a size if they have one, that cannot be mistaken for another dish of the same restaurant.
  const clear = (r: (typeof all)[number]) => r.dishes.filter((d) => /^[A-Za-z][A-Za-z -]+( \([A-Za-z]+\))?$/.test(d.name) && d.pricePaise >= 11_000 && d.pricePaise <= 40_000
    && r.dishes.every((o) => o.id === d.id || !o.name.toLowerCase().includes(d.name.toLowerCase())));
  const open = all.filter((r) => isRestaurantOpen(r, now) && r.minOrderPaise === null && all.every((o) => o.id === r.id || !o.name.includes(r.name)));
  for (const a of open) {
    const [x, ...others] = clear(a);
    const y = x && others.find((d) => dishOf(d.name) !== dishOf(x.name));
    if (!x || !y) continue;
    for (const b of open) {
      const z = b.id !== a.id && b.city === a.city ? clear(b).find((d) => a.dishes.every((o) => dishOf(o.name) !== dishOf(d.name))) : undefined;
      if (z) return { city: a.city, a: { id: a.id, name: a.name, menu: a.dishes.map(pick) }, b: { id: b.id, name: b.name, menu: b.dishes.map(pick) }, x: pick(x), y: pick(y), z: pick(z), many: Math.ceil(210_000 / x.pricePaise) };
    }
  }
  return null;
}
/** The same choice from files, before there is a database. */
export function chooseFromFiles({ restaurants, dishes }: ReturnType<typeof loadDirectory>, now: Date): Picks | null {
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  return chooseFrom(restaurants.filter((r) => r.active !== false && !r.descriptionFlagged).sort(byId).map((r) => ({
    id: r.id, name: r.name, city: r.city, active: true, isOpen: r.isOpen ?? true, opensAtMin: r.opensAtMin ?? null, closesAtMin: r.closesAtMin ?? null, minOrderPaise: r.minOrderPaise ?? null,
    dishes: dishes.filter((d) => d.restaurantId === r.id && d.available !== false).sort(byId),
  })), now);
}
