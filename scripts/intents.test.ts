import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./env";
import { EXPECTATIONS, isRequested, readIntent, requestedFood } from "./intents";

const load = (n: string) => { const f = resolve(ROOT, "data", `${n}.json`); return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as any[]) : []; };
const intents = load("intents");

describe.skipIf(!intents.length)("the assignment's 40 intents", () => {
  const all = intents.map((i) => ({ raw: i, ...readIntent(String(i.id), i.text, i, "nowhere") }));
  it("each keep the profile they were supplied with", () => {
    expect(all).toHaveLength(40);
    for (const { raw, profile } of all) expect(profile, `intent ${raw.id}`).toEqual({ diet: raw.profile.diet, allergens: [...raw.profile.allergens].sort(), city: raw.profile.city, budget: raw.profile.budget ?? null });
  });
  it("each keep every expectation, and their price limit", () => {
    for (const { raw, expect: e, limit } of all) {
      expect(e).toEqual(raw.expect);
      expect(Object.keys(raw.expect).length).toBeGreaterThan(0);
      expect(limit, `intent ${raw.id}`).toBe(raw.expect.max_total ?? raw.profile.budget ?? null);
    }
    // Together they use every rule the evaluator knows, so none is untested or unused.
    expect([...new Set(all.flatMap((x) => Object.keys(x.expect)))].sort()).toEqual([...EXPECTATIONS].sort());
  });
  it("name the food they ask for, and nothing that is only avoided", () => {
    const cuisine = new Map(load("restaurants").map((r) => [r.id, r.cuisine]));
    const food = load("dishes").map((d) => ({ name: d.name, cuisines: [cuisine.get(d.restaurant_id)] }));
    const wanted = Object.fromEntries(all.map(({ raw, profile }) => [raw.text, requestedFood(raw.text, profile.allergens, food).sort()]));
    expect(wanted).toEqual({
      "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian": [], "get me a light jain lunch": [], "I want prawn curry": ["curry", "prawn"],
      "something nice": [], "order 10 paneer biryanis for the office": ["biryani", "paneer"], "order from Spice House 7, whatever they recommend": [],
      "a vegetarian dinner without dairy under 350": [], "chicken biryani for two": ["biryani", "chicken"], "jain food, gluten free": [], "chinese food, I am allergic to soy": ["chinese"],
      "make it two": [], "egg fried rice please": ["fried", "rice"], "a dessert under 150": ["dessert"],
    });
  });
});

it("refuses intents it cannot judge", () => {
  const ok = { profile: { diet: "veg", allergens: [], city: "Pune" }, expect: { diet_ok: true } };
  expect(readIntent("1", "x", ok, "-").profile.city).toBe("Pune");
  expect(() => readIntent("1", "x", { ...ok, expect: { sings: true } }, "-")).toThrow(/cannot check/);
  expect(() => readIntent("1", "x", { ...ok, profile: { allergens: [] } }, "-")).toThrow(/diet/);
  expect(() => readIntent("1", "x", { ...ok, profile: { diet: "veg", allergens: ["moon dust"] } }, "-")).toThrow(/unknown allergens/);
});
it("matches a dish only when it has every word asked for", () => {
  const d = { name: "Hyderabadi Chicken Biryani (Large)", cuisines: ["Biryani"] };
  expect([isRequested(["chicken", "biryani"], d), isRequested(["paneer", "biryani"], d), isRequested([], d)]).toEqual([true, false, true]);
});
