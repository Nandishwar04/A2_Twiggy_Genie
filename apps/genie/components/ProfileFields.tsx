"use client";
import { useState, type ReactNode } from "react";
import { DIET_NAMES, allergenName } from "@/lib/limits";

export interface ProfileValues { name: string; city: string; address: string; diet: string; allergens: string[]; budget: number | null }
export const emptyProfile: ProfileValues = { name: "", city: "Hyderabad", address: "", diet: "veg", allergens: [], budget: 500 };

const DIETS = [["veg", "No egg, fish or meat"], ["jain", "Only dishes marked Jain"], ["eggetarian", "Vegetarian, and egg"], ["nonveg", "Everything"]] as const;
const COMMON: [string, string][] = [["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["egg", "Egg"], ["gluten", "Gluten"], ["soy", "Soy"], ["fish", "Fish"], ["shellfish", "Shellfish"], ["sesame", "Sesame"], ["mustard", "Mustard"]];
const CITIES = ["Hyderabad", "Bengaluru", "Mumbai", "Delhi", "Chennai", "Pune", "Kolkata", "Ahmedabad", "Jaipur", "Gurugram", "Noida", "Kochi"];

const Group = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => (
  <fieldset className="space-y-3 border-t border-line pt-4"><legend className="float-left mb-1 w-full font-display text-h3 font-bold">{title}</legend>{note && <p className="clear-both text-sm text-muted">{note}</p>}<div className="clear-both space-y-3">{children}</div></fieldset>
);
const tile = "border border-control bg-surface has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary";

export function ProfileFields({ value: v, onChange }: { value: ProfileValues; onChange: (v: ProfileValues) => void }) {
  const set = (p: Partial<ProfileValues>) => onChange({ ...v, ...p });
  const [budget, setBudget] = useState(v.budget?.toString() ?? "");
  const allergens = [...COMMON, ...v.allergens.filter((a) => !COMMON.some(([k]) => k === a)).map((a): [string, string] => [a, allergenName(a)])];
  return (
    <div className="space-y-5">
      <Group title="What you eat">
        <div className="grid grid-cols-2 gap-2">
          {DIETS.map(([k, l]) => (
            <label key={k} className={`flex min-h-16 flex-col justify-center rounded-control px-3 py-2 has-checked:border-2 has-checked:border-primary has-checked:bg-tint has-checked:text-on-tint ${tile}`}>
              <input type="radio" name="diet" value={k} className="sr-only" checked={v.diet === k} onChange={() => set({ diet: k })} /><span className="text-[0.9375rem] font-bold">{DIET_NAMES[k]}</span><span className="text-[0.8125rem] leading-tight">{l}</span>
            </label>
          ))}
        </div>
      </Group>
      <Group title="Allergies" note="Tap everything you must avoid. Dishes without confirmed allergen information are then hidden.">
        <div className="flex flex-wrap gap-2">
          {allergens.map(([k, l]) => (
            <label key={k} className={`group/a inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold select-none has-checked:border-error has-checked:bg-error-wash has-checked:font-bold has-checked:text-error ${tile}`}>
              <input type="checkbox" className="sr-only" checked={v.allergens.includes(k)} onChange={(e) => set({ allergens: e.target.checked ? [...v.allergens, k] : v.allergens.filter((a) => a !== k) })} /><span aria-hidden="true" className="hidden group-has-checked/a:inline">✕</span>{l}
            </label>
          ))}
        </div>
      </Group>
      <Group title="Budget">
        <label className="block text-sm font-bold">Budget per order (₹)
          <input className="field mt-1 font-normal" inputMode="decimal" placeholder="No limit" value={budget} onChange={(e) => { setBudget(e.target.value); set({ budget: Number(e.target.value) || null }); }} />
          <span className="mt-1 block text-sm font-normal text-muted">You can go over it, but you’ll be asked each time.</span>
        </label>
      </Group>
      <Group title="You and your address">
        <label className="block text-sm font-bold">Name<input className="field mt-1 font-normal" required maxLength={80} autoComplete="name" value={v.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="block text-sm font-bold">City
          <select className="field mt-1 font-normal" value={v.city} onChange={(e) => set({ city: e.target.value })}>{[...new Set([...CITIES, v.city])].map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="block text-sm font-bold">Delivery address<input className="field mt-1 font-normal" maxLength={200} autoComplete="street-address" placeholder="Flat, street, area" value={v.address} onChange={(e) => set({ address: e.target.value })} /></label>
      </Group>
    </div>
  );
}
