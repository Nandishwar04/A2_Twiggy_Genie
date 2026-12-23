import type { Diet, SearchResult, UserView } from "@twiggy/shared";

/**
 * Restrictions on top of the profile, for this visit only, such as "no peanuts" said to Genie or a Jain filter. A menu does not repeat which
 * restrictions it was asked for, so the page carries them itself, from a search to the menu and on to the cart. The server only ever lets them tighten.
 */
export interface Extra { diet: Diet | null; avoid: string[] }
export const NO_EXTRA: Extra = { diet: null, avoid: [] };
export type Applied = SearchResult["applied"];

export const extraFrom = (applied: Pick<Applied, "diets" | "exclude_allergens">, user: UserView): Extra => ({
  diet: applied.diets.find((d) => d !== user.diet) ?? null,
  avoid: applied.exclude_allergens.filter((a) => !user.allergens.includes(a)),
});
/** Everything that applies, in the shape a search reports it. */
export const appliedWith = (user: UserView, extra: Extra): Applied => ({
  diets: [...new Set([user.diet, ...(extra.diet ? [extra.diet] : [])])], exclude_allergens: [...new Set([...user.allergens, ...extra.avoid])].sort(),
  max_total: user.budget, max_price: null, max_eta_minutes: null,
});
/** As tool arguments. */
export const extraArgs = (e: Extra) => ({ ...(e.diet ? { diet: e.diet } : {}), ...(e.avoid.length ? { exclude_allergens: e.avoid } : {}) });

/** Diets that are stricter than the profile's, offered as filters. */
const STRICTER: Record<Diet, Diet[]> = { nonveg: ["veg", "eggetarian", "jain"], eggetarian: ["veg", "jain"], veg: ["jain"], jain: [] };
export const stricterDiets = (d: Diet) => STRICTER[d];
export const DIET_NAMES: Record<Diet, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };
export const allergenName = (a: string) => a.replaceAll("_", " ");
