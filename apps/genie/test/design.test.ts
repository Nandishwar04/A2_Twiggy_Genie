import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { RestaurantView, UserView } from "@twiggy/shared";
import { describe, expect, it } from "vitest";
import { FOODS, photoOf, shapeOf, splitDish } from "../lib/food";
import photos from "../lib/food-photos.json";
import { nextOpening, openingText } from "../lib/hours";
import { appliedWith, extraArgs, extraFrom, stricterDiets } from "../lib/limits";
import { asTheme } from "../lib/theme-shared";

const APP = resolve(import.meta.dirname, "..");
const css = readFileSync(resolve(APP, "app/globals.css"), "utf8");
const tokens = Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(?:light-dark\((#\w{6}),\s*(#\w{6})\)|(#\w{6}));/g)].map((m) => [m[1]!, [m[2] ?? m[4]!, m[3] ?? m[4]!] as const]));
const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

describe("colours", () => {
  it.each([
    ...["canvas", "surface", "raised", "sunken"].flatMap((g) => [["ink", g, 4.5], ["muted", g, 4.5], ["primary", g, 4.5], ["control", g, 3]] as const),
    ["on-primary", "primary", 4.5], ["on-primary", "primary-hover", 4.5], ["on-tint", "tint", 4.5], ["on-hero", "hero", 4.5], ["on-error", "error", 4.5], ["on-accent", "mango", 4.5], ["on-accent", "papaya", 4.5], ["on-accent", "lime", 4.5],
    ["success", "success-wash", 4.5], ["warning", "warning-wash", 4.5], ["error", "error-wash", 4.5], ["ink", "warning-wash", 4.5], ["ink", "error-wash", 4.5], ["warning", "surface", 4.5], ["error", "surface", 4.5],
    ["mark-veg", "plate", 3], ["mark-egg", "plate", 3], ["mark-nonveg", "plate", 3], ["mark-unknown", "plate", 3],
  ] as const)("%s on %s reaches %d in both themes", (text, ground, least) => {
    for (const i of [0, 1] as const) expect(contrast(tokens[text]![i], tokens[ground]![i])).toBeGreaterThanOrEqual(least);
  });
  it("are named only by the tokens", () => {
    for (const f of readdirSync(resolve(APP, "components"))) expect(`${f}: ${readFileSync(resolve(APP, "components", f), "utf8").match(/#[0-9a-f]{6}\b|\brgba?\(|\b(?:bg|text|border)-(?:red|green|gray|slate|blue|white|black)\b/i)?.[0] ?? "none"}`).toBe(`${f}: none`);
  });
  it("accept only a known theme from a cookie", () => { expect([asTheme("dark"), asTheme("\"><script>"), asTheme(undefined)]).toEqual(["dark", "system", "system"]); });
});

describe("food pictures", () => {
  it("cover all 46 base dishes of the dataset, whatever the variant", () => {
    const names = new Set((JSON.parse(readFileSync(resolve(APP, "../../data/dishes.json"), "utf8")) as { name: string }[]).map((d) => splitDish(d.name).base));
    expect([...names].sort()).toEqual(FOODS.map((f) => f.name).sort()); expect(new Set(FOODS.map((f) => f.slug)).size).toBe(46);
  });
  it("splits off only a variant", () => {
    expect(splitDish("Veg Thali (Coastal) (Large)")).toEqual({ base: "Veg Thali (Coastal)", variant: "Large" });
    expect(splitDish("Veg Thali (Coastal)").variant).toBeNull(); expect(splitDish("Phulka (2 pcs)").variant).toBeNull();
  });
  it("lists exactly the files that exist, and never guesses", () => {
    expect([...photos].sort()).toEqual(FOODS.map((f) => f.slug).sort());
    for (const s of photos) expect(existsSync(resolve(APP, `public/food/${s}.webp`))).toBe(true);
    expect(photoOf("Mutton Biryani (Combo)")).toBe("/food/mutton-biryani.webp"); expect(photoOf("Mutton Dum Biryani")).toBeNull(); expect(photoOf("constructor")).toBeNull();
    expect(shapeOf("Something Unheard Of")).toBe("curry");
  });
});

describe("restrictions on the way from a search to the cart", () => {
  const user = { diet: "veg", allergens: ["peanut"] } as UserView;
  it("adds what was asked for to the profile, and can never take away from it", () => {
    const extra = extraFrom({ diets: ["veg", "jain"], exclude_allergens: ["peanut", "dairy"] }, user);
    expect(extra).toEqual({ diet: "jain", avoid: ["dairy"] });
    expect(appliedWith(user, extra).exclude_allergens.sort()).toEqual(["dairy", "peanut"]); expect(appliedWith(user, extra).diets).toEqual(expect.arrayContaining(["veg", "jain"]));
    expect(appliedWith(user, { diet: null, avoid: [] }).exclude_allergens).toEqual(["peanut"]);
    expect(extraArgs(extra)).toEqual({ diet: "jain", exclude_allergens: ["dairy"] }); expect(extraArgs({ diet: null, avoid: [] })).toEqual({});
  });
  it("offers only stricter diets", () => { expect(stricterDiets("veg")).toEqual(["jain"]); expect(stricterDiets("jain")).toEqual([]); expect(stricterDiets("nonveg")).not.toContain("nonveg"); });
});

describe("opening times", () => {
  const place = (o: Partial<RestaurantView>) => ({ is_open: false, open_hours: "10:00-23:00", closed_reason: "OUTSIDE_HOURS", ...o }) as RestaurantView;
  it("finds the next opening in India's time, and says nothing when nobody has hours", () => {
    const four = new Date("2026-12-21T22:30:00Z"); // 04:00 in India
    expect(nextOpening([place({ open_hours: "18:00-02:00" }), place({})], four)).toMatch(/10/); expect(nextOpening([place({ open_hours: null })], four)).toBeNull();
    expect(openingText(place({ is_open: true }))).toMatch(/open/i);
  });
});
