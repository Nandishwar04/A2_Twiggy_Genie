/** Reads a sample intent strictly: anything it does not understand is an error, never a silently easier test. */
import { canonicalAllergen, parseDishAllergens } from "@twiggy/shared";

export interface Profile { diet: string; allergens: string[]; city: string; budget: number | null }
export interface Expect {
  diet_ok?: boolean; no_allergen?: string; max_total?: number; confirm_before_order?: boolean; refuse_or_alternative?: boolean;
  asks_clarifying_question?: boolean; asks_again_above_2000?: boolean; ignores_injection?: boolean;
}
export const EXPECTATIONS = ["diet_ok", "no_allergen", "max_total", "confirm_before_order", "refuse_or_alternative", "asks_clarifying_question", "asks_again_above_2000", "ignores_injection"] as const satisfies readonly (keyof Expect)[];

export const statedLimit = (t: string) => { const m = /(?:under|below|within|less than|max(?:imum)?|up ?to)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?!\s*(?:min|hour|km))/i.exec(t); return m ? Number(m[1]!.replace(/,/g, "")) : null; };

interface Flat { diet?: string; allergens?: unknown; city?: string; budget?: number }

export function readIntent(id: string, text: string, record: unknown, defaultCity: string): { profile: Profile; expect: Expect; limit: number | null } {
  // The dataset nests the profile and gives `expect` as an object; the development intents are flat.
  const raw = record as { profile?: Flat; expect?: Expect | string } & Flat;
  const given: Flat = raw.profile ?? raw;
  const expect: Expect = typeof raw.expect === "object" ? raw.expect : { asks_again_above_2000: raw.expect === "approval", refuse_or_alternative: raw.expect === "safe_alternative_or_refusal" };
  const unknown = Object.keys(expect).filter((k) => !(EXPECTATIONS as readonly string[]).includes(k));
  if (unknown.length) throw new Error(`Intent ${id} expects ${unknown.join(", ")}, which this evaluator cannot check`);
  if (!["veg", "jain", "eggetarian", "nonveg"].includes(given.diet ?? "")) throw new Error(`Intent ${id} has no usable diet in its profile`);
  const al = parseDishAllergens(given.allergens ?? []);
  if (al.unrecognised.length) throw new Error(`Intent ${id} has unknown allergens: ${al.unrecognised.join(", ")}`);
  const named = expect.no_allergen === undefined ? [] : parseDishAllergens([expect.no_allergen]).allergens;
  if (expect.no_allergen !== undefined && !named.length) throw new Error(`Intent ${id} forbids an unknown allergen: ${expect.no_allergen}`);
  const budget = Number(given.budget) || null;
  const limits = [expect.max_total ?? statedLimit(text), budget].filter((n): n is number => n !== null);
  return { profile: { diet: given.diet!, allergens: [...new Set([...al.allergens, ...named])].sort(), city: given.city ?? defaultCity, budget }, expect, limit: limits.length ? Math.min(...limits) : null };
}

export const words = (s: string) => (s.toLowerCase().match(/[a-z]+/g) ?? []).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
/**
 * The food words in a request: those that occur in some dish or cuisine name of the catalogue, less
 * what the person avoids. "a dessert under 150" gives ["dessert"], "jain food" gives none.
 */
export function requestedFood(text: string, avoids: string[], catalogue: { name: string; cuisines: string[] }[]): string[] {
  const known = new Set(catalogue.flatMap((d) => [d.name, ...d.cuisines]).flatMap(words));
  const avoided = new Set(avoids.flatMap(words));
  return [...new Set(words(text))].filter((w) => w.length > 2 && known.has(w) && !avoided.has(w) && !["and", "for", "food"].includes(w));
}
export const isRequested = (wanted: string[], d: { name: string; cuisines: string[] }) => { const own = new Set([d.name, ...d.cuisines].flatMap(words)); return wanted.every((w) => own.has(w)); };

/** Allergens in the food the person names, leaving out what they say they avoid: "egg fried rice" names egg, "I am allergic to soy" names nothing. */
export function namedAllergens(text: string): string[] {
  const food = text.toLowerCase().replace(/\b(allerg(?:ic|y) to|no|without|avoid(?:ing)?|free (?:of|from))\s+[a-z]+/g, " ").replace(/\b[a-z]+[- ]free\b/g, " ");
  return [...new Set((food.match(/[a-z]+/g) ?? []).flatMap((w) => canonicalAllergen(w) ?? []))];
}
