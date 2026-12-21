import { dietAllows, type Diet, type DishDiet } from "./diet";
import type { AllergenStatus } from "./allergens";

/** A person's hard restrictions. `diets` is a conjunction: every listed diet must permit the dish. */
export interface Restrictions {
  diets: readonly Diet[];
  allergens: readonly string[];
}

export interface DishFacts {
  diet: DishDiet;
  allergens: readonly string[];
  allergenStatus: AllergenStatus;
}

export type ViolationCode = "DIET" | "DIET_UNKNOWN" | "ALLERGEN" | "ALLERGEN_UNKNOWN";
export interface Violation {
  code: ViolationCode;
  message: string;
}

/**
 * The single definition of whether a person may be served a dish. Search, cart,
 * preview and placement all call this; nothing else decides it. It only looks at
 * structured fields, so no description text can influence the outcome.
 */
export function dishViolations(dish: DishFacts, r: Restrictions): Violation[] {
  const out: Violation[] = [];
  const failing = r.diets.filter((d) => !dietAllows(d, dish));
  if (failing.length) {
    out.push(
      dish.diet === "UNKNOWN"
        ? { code: "DIET_UNKNOWN", message: `Dietary classification is missing, so it cannot be verified as ${failing.join(" / ")}` }
        : { code: "DIET", message: `Not suitable for a ${failing.join(" / ")} diet` },
    );
  }
  const hits = r.allergens.filter((a) => dish.allergens.includes(a));
  if (hits.length) out.push({ code: "ALLERGEN", message: `Contains restricted allergen: ${hits.join(", ")}` });
  else if (r.allergens.length && dish.allergenStatus !== "KNOWN") {
    out.push({
      code: "ALLERGEN_UNKNOWN",
      message: `Allergen information is ${dish.allergenStatus === "UNKNOWN" ? "missing" : "ambiguous"}, so it cannot be verified as free of ${r.allergens.join(", ")}`,
    });
  }
  return out;
}
