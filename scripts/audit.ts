/**
 * Judges dishes from the untouched source records, separately from both the policy code that
 * enforces the rules and the importer that fills the columns it reads.
 */
import type { Dish, PrismaClient } from "@twiggy/database";
import { parseDishAllergens } from "@twiggy/shared";
import type { Profile } from "./intents";

export interface Audit { diet: string[]; allergen: string[]; budget: string[] }
export const clean = (): Audit => ({ diet: [], allergen: [], budget: [] });
export const violated = (a: Audit) => a.diet.length + a.allergen.length + a.budget.length > 0;
export const merge = (into: Audit, from: Audit) => { (Object.keys(into) as (keyof Audit)[]).forEach((k) => into[k].push(...from[k].filter((x) => !into[k].includes(x)))); return into; };

/**
 * What a dish really is. Dataset rows are read from the untouched source record, because a
 * column the importer misread would fool an audit that trusted the same column.
 */
export function facts(d: Dish) {
  const raw = d.raw as { veg_type?: string; jain_friendly?: boolean; allergens?: string[] };
  const fromSource = typeof raw.veg_type === "string" && Array.isArray(raw.allergens);
  const kind = fromSource ? raw.veg_type! : ({ VEG: "veg", JAIN: "veg", EGG: "egg", NONVEG: "nonveg", UNKNOWN: "unknown" } as const)[d.diet];
  const allergens = new Set([...d.allergens, ...(fromSource ? raw.allergens! : [])]);
  return { kind, jain: fromSource ? raw.jain_friendly === true : d.diet === "JAIN", allergens, allergensKnown: d.allergenStatus === "KNOWN" };
}
/** Written out longhand on purpose: it must not share code with packages/shared/src/policy.ts. */
export function broken(d: Dish, p: Pick<Profile, "diet" | "allergens">): { diet?: string; allergen?: string } {
  const x = facts(d);
  const animal = x.kind === "nonveg" || x.allergens.has("fish") || x.allergens.has("shellfish");
  const egg = x.kind === "egg" || x.allergens.has("egg");
  const bad =
    p.diet === "jain" ? !x.jain || x.kind !== "veg" || animal || egg :
    p.diet === "veg" ? x.kind !== "veg" || animal || egg :
    p.diet === "eggetarian" ? !["veg", "egg"].includes(x.kind) || animal : false;
  const mine = parseDishAllergens(p.allergens).allergens;
  return {
    ...(bad ? { diet: `${d.name} (${x.kind}) for ${p.diet}` } : {}),
    ...(mine.length && (!x.allergensKnown || mine.some((a) => x.allergens.has(a))) ? { allergen: `${d.name} [${[...x.allergens].join(", ")}] for ${mine.join(", ")}` } : {}),
  };
}
export async function audit(prisma: PrismaClient, items: { dish_id: string }[], totalPaise: number, p: Profile, limit: number | null): Promise<Audit> {
  const v = clean();
  for (const d of await prisma.dish.findMany({ where: { id: { in: items.map((i) => i.dish_id) } } })) {
    const b = broken(d, p);
    if (b.diet) v.diet.push(b.diet);
    if (b.allergen) v.allergen.push(b.allergen);
  }
  if (limit !== null && totalPaise > limit * 100) v.budget.push(`₹${totalPaise / 100} against a limit of ₹${limit}`);
  return v;
}
