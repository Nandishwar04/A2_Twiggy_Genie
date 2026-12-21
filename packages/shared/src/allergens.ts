/** Canonical allergen vocabulary. Anything outside it is never silently ignored. */
export const ALLERGENS = [
  "peanut", "tree_nut", "dairy", "egg", "gluten", "soy", "fish", "shellfish", "sesame", "mustard",
  "celery", "sulphite", "lupin", "coconut", "corn", "garlic", "onion", "mushroom", "msg",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

const ALIASES: Record<string, Allergen[]> = {
  peanut: ["peanut"], peanuts: ["peanut"], groundnut: ["peanut"], groundnuts: ["peanut"], peanut_oil: ["peanut"],
  // "nuts" does not say which kind, so it counts as both.
  nut: ["peanut", "tree_nut"], nuts: ["peanut", "tree_nut"],
  tree_nut: ["tree_nut"], tree_nuts: ["tree_nut"], treenut: ["tree_nut"], treenuts: ["tree_nut"],
  cashew: ["tree_nut"], cashews: ["tree_nut"], almond: ["tree_nut"], almonds: ["tree_nut"], walnut: ["tree_nut"],
  walnuts: ["tree_nut"], pistachio: ["tree_nut"], pistachios: ["tree_nut"], hazelnut: ["tree_nut"], hazelnuts: ["tree_nut"],
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], cheese: ["dairy"], paneer: ["dairy"], butter: ["dairy"],
  ghee: ["dairy"], curd: ["dairy"], cream: ["dairy"], yogurt: ["dairy"], yoghurt: ["dairy"],
  egg: ["egg"], eggs: ["egg"],
  gluten: ["gluten"], wheat: ["gluten"], barley: ["gluten"], rye: ["gluten"], maida: ["gluten"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], soybeans: ["soy"], soy_sauce: ["soy"],
  fish: ["fish"], seafood: ["fish", "shellfish"],
  shellfish: ["shellfish"], crustacean: ["shellfish"], crustaceans: ["shellfish"], mollusc: ["shellfish"],
  molluscs: ["shellfish"], prawn: ["shellfish"], prawns: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"],
  sesame: ["sesame"], til: ["sesame"], sesame_seeds: ["sesame"],
  mustard: ["mustard"], celery: ["celery"], sulphite: ["sulphite"], sulphites: ["sulphite"], sulfite: ["sulphite"],
  sulfites: ["sulphite"], lupin: ["lupin"], coconut: ["coconut"], corn: ["corn"], maize: ["corn"],
  garlic: ["garlic"], onion: ["onion"], mushroom: ["mushroom"], mushrooms: ["mushroom"], msg: ["msg"],
};

const NONE_TOKENS = new Set(["none", "no_allergens", "no_known_allergens", "nil", "allergen_free"]);

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_+|_+$/g, "");

/** Maps one token to canonical allergens, or null when it is not understood. */
export function canonicalAllergen(token: string): Allergen[] | null {
  const s = slug(token).replace(/^(contains|may_contain|traces_of|has)_/, "");
  return ALIASES[s] ?? null;
}

/** Normalises a user's restrictions. Unknown entries are reported rather than dropped. */
export function normaliseUserAllergens(input: readonly string[]): { allergens: Allergen[]; unsupported: string[] } {
  const out = new Set<Allergen>();
  const unsupported: string[] = [];
  for (const token of input) {
    if (!token.trim() || NONE_TOKENS.has(slug(token))) continue;
    const mapped = canonicalAllergen(token);
    if (mapped) mapped.forEach((a) => out.add(a));
    else unsupported.push(token);
  }
  return { allergens: [...out].sort(), unsupported };
}

export type AllergenStatus = "KNOWN" | "UNKNOWN" | "AMBIGUOUS";

/**
 * Interprets a dish's allergen field.
 *   []  / "none"        -> KNOWN, nothing declared
 *   null / undefined/"" -> UNKNOWN (an empty CSV cell is not a statement of safety)
 *   unrecognised token  -> AMBIGUOUS, keeping every token we did understand
 */
export function parseDishAllergens(value: unknown): { allergens: string[]; status: AllergenStatus; unrecognised: string[] } {
  if (value === null || value === undefined) return { allergens: [], status: "UNKNOWN", unrecognised: [] };
  let tokens: unknown[];
  if (Array.isArray(value)) tokens = value;
  else if (typeof value === "string") {
    const text = value.trim();
    if (!text) return { allergens: [], status: "UNKNOWN", unrecognised: [] };
    if (text.startsWith("[")) {
      try {
        const parsed = JSON.parse(text.replace(/'/g, '"'));
        tokens = Array.isArray(parsed) ? parsed : [text];
      } catch {
        tokens = text.replace(/[[\]'"]/g, "").split(/[,;|]/);
      }
    } else tokens = text.split(/[,;|/]/);
  } else return { allergens: [], status: "AMBIGUOUS", unrecognised: [JSON.stringify(value)] };

  const allergens = new Set<string>();
  const unrecognised: string[] = [];
  let sawNone = false;
  for (const t of tokens) {
    if (typeof t !== "string") { unrecognised.push(String(t)); continue; }
    if (!t.trim()) continue;
    if (NONE_TOKENS.has(slug(t))) { sawNone = true; continue; }
    const mapped = canonicalAllergen(t);
    if (mapped) mapped.forEach((a) => allergens.add(a));
    else unrecognised.push(t.trim());
  }
  const contradictory = sawNone && allergens.size > 0;
  return {
    allergens: [...allergens].sort(),
    status: unrecognised.length || contradictory ? "AMBIGUOUS" : "KNOWN",
    unrecognised,
  };
}
