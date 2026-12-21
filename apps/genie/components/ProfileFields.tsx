"use client";
import { useState } from "react";

export interface ProfileValues { name: string; city: string; address: string; diet: string; allergens: string[]; budget: number | null }
export const emptyProfile: ProfileValues = { name: "", city: "Hyderabad", address: "", diet: "veg", allergens: [], budget: 500 };

const DIETS = [["veg", "Vegetarian"], ["jain", "Jain"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-vegetarian"]] as const;
const COMMON: [string, string][] = [["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["egg", "Egg"], ["gluten", "Gluten"], ["soy", "Soy"], ["fish", "Fish"], ["shellfish", "Shellfish"], ["sesame", "Sesame"], ["mustard", "Mustard"]];
const CITIES = ["Hyderabad", "Bengaluru", "Mumbai", "Delhi", "Chennai", "Pune", "Kolkata", "Ahmedabad", "Jaipur", "Gurugram", "Noida", "Kochi"];

export function ProfileFields({ value: v, onChange }: { value: ProfileValues; onChange: (v: ProfileValues) => void }) {
  const set = (p: Partial<ProfileValues>) => onChange({ ...v, ...p });
  const [budget, setBudget] = useState(v.budget?.toString() ?? "");
  const allergens = [...COMMON, ...v.allergens.filter((a) => !COMMON.some(([k]) => k === a)).map((a): [string, string] => [a, a.replace("_", " ")])];
  return (
    <div className="space-y-4">
      <label className="block text-sm font-semibold">Name<input className="field mt-1 font-normal" required maxLength={80} autoComplete="name" value={v.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-semibold">City
          <select className="field mt-1 font-normal" value={v.city} onChange={(e) => set({ city: e.target.value })}>{[...new Set([...CITIES, v.city])].map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="block text-sm font-semibold">Budget per order (₹)
          <input className="field mt-1 font-normal" inputMode="decimal" placeholder="No limit" value={budget} onChange={(e) => { setBudget(e.target.value); set({ budget: Number(e.target.value) || null }); }} />
        </label>
      </div>
      <label className="block text-sm font-semibold">Delivery address<input className="field mt-1 font-normal" maxLength={200} autoComplete="street-address" placeholder="Flat, street, area" value={v.address} onChange={(e) => set({ address: e.target.value })} /></label>
      <label className="block text-sm font-semibold">Diet
        <select className="field mt-1 font-normal" value={v.diet} onChange={(e) => set({ diet: e.target.value })}>{DIETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </label>
      <fieldset>
        <legend className="text-sm font-semibold">Allergies</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {allergens.map(([k, l]) => (
            <label key={k} className="cursor-pointer rounded-md border border-line px-2.5 py-1.5 text-sm select-none has-checked:border-chilli has-checked:bg-chilli-wash has-checked:font-semibold has-checked:text-chilli has-focus-visible:outline-2 has-focus-visible:outline-leaf">
              <input type="checkbox" className="sr-only" checked={v.allergens.includes(k)} onChange={(e) => set({ allergens: e.target.checked ? [...v.allergens, k] : v.allergens.filter((a) => a !== k) })} />{l}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
