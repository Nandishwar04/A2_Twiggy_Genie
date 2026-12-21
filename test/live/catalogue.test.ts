import { describe, expect, it } from "vitest";
import { chooseFrom } from "./catalogue";

const dishes = (...names: string[]) => names.map((name, i) => ({ id: `${name}-${i}`, name, pricePaise: 20_000 }));
const shop = (id: string, names: string[], more: object = {}) => ({ id, name: `Shop ${id}`, city: "Pune", active: true, isOpen: true, opensAtMin: 600, closesAtMin: 1380, minOrderPaise: null, dishes: dishes(...names), ...more });
const noon = new Date("2026-12-21T06:30:00Z"); // 12:00 in India
const A = shop("A", ["Dabeli", "Dabeli", "Dabeli (Large)", "Dabeli (Combo)", "Vada Pav (Regular)", "Pani Puri"]);
const B = shop("B", ["Dabeli (Regular)", "Idli (Large)"]);

describe("choosing what the live tests order", () => {
  it("takes names that fit exactly one dish, and different dishes", () => {
    expect(chooseFrom([A, B], noon)).toMatchObject({ city: "Pune", a: { id: "A" }, b: { id: "B" }, x: { name: "Dabeli (Large)" }, y: { name: "Vada Pav (Regular)" }, z: { name: "Idli (Large)" }, many: 11 });
  });
  it("chooses nothing when the restaurants are closed or in different cities", () => {
    expect(chooseFrom([A, B], new Date("2026-12-21T18:30:00Z"))).toBeNull();
    expect(chooseFrom([A, { ...B, city: "Delhi" }], noon)).toBeNull();
  });
});
