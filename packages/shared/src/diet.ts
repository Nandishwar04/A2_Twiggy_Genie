export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const DISH_DIETS = ["VEG", "JAIN", "EGG", "NONVEG", "UNKNOWN"] as const;
export type DishDiet = (typeof DISH_DIETS)[number];

/** Which dish classes each diet may eat. UNKNOWN is only ever acceptable to someone with no dietary restriction. */
export const PERMITTED: Record<Diet, readonly DishDiet[]> = {
  jain: ["JAIN"],
  veg: ["JAIN", "VEG"],
  eggetarian: ["JAIN", "VEG", "EGG"],
  nonveg: ["JAIN", "VEG", "EGG", "NONVEG", "UNKNOWN"],
};

/** Allergens whose presence contradicts a vegetarian label. */
const ANIMAL_ALLERGENS = ["fish", "shellfish"];

/**
 * Structured-metadata check. A dish labelled VEG that also declares egg, fish or
 * shellfish is contradictory, so the stricter reading wins.
 */
export function dietAllows(diet: Diet, dish: { diet: DishDiet; allergens: readonly string[] }): boolean {
  if (!PERMITTED[diet].includes(dish.diet)) return false;
  if (diet !== "nonveg" && dish.allergens.some((a) => ANIMAL_ALLERGENS.includes(a))) return false;
  if ((diet === "veg" || diet === "jain") && dish.allergens.includes("egg")) return false;
  return true;
}

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z]+/g, "");

const DISH_DIET_ALIASES: Record<string, DishDiet> = {
  veg: "VEG", vegetarian: "VEG", pureveg: "VEG", vegan: "VEG", v: "VEG",
  jain: "JAIN", jainfriendly: "JAIN", jainveg: "JAIN", vegjain: "JAIN",
  egg: "EGG", eggetarian: "EGG", containsegg: "EGG", eggitarian: "EGG",
  nonveg: "NONVEG", nonvegetarian: "NONVEG", nv: "NONVEG", meat: "NONVEG", chicken: "NONVEG", mutton: "NONVEG",
  fish: "NONVEG", seafood: "NONVEG", beef: "NONVEG", pork: "NONVEG",
};

/** Returns UNKNOWN for anything not explicitly understood. */
export function parseDishDiet(value: unknown): DishDiet {
  if (typeof value !== "string") return "UNKNOWN";
  return DISH_DIET_ALIASES[slug(value)] ?? "UNKNOWN";
}
