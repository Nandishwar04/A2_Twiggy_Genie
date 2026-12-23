"use client";
import { setTheme, useIsDark, useTheme } from "@/lib/theme";
import type { Theme } from "@/lib/theme-shared";
import { MoonIcon, SunIcon } from "./icons";

const THEMES: [Theme, string][] = [["system", "Same as device"], ["light", "Light"], ["dark", "Dark"]];
export function ThemePicker() {
  const theme = useTheme();
  return (
    <fieldset>
      <legend className="text-sm font-bold">Appearance</legend>
      <div className="mt-1.5 flex gap-1 rounded-control bg-sunken p-1">
        {THEMES.map(([k, l]) => (
          <label key={k} className="flex min-h-11 flex-1 items-center justify-center rounded-[0.6rem] px-2 text-center text-sm font-bold text-muted has-checked:bg-raised has-checked:text-ink has-checked:shadow-sm has-focus-visible:outline-3 has-focus-visible:outline-primary">
            <input type="radio" name="theme" value={k} className="sr-only" checked={theme === k} onChange={() => setTheme(k)} />{l}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function ThemeButton({ onHero = false }: { onHero?: boolean }) {
  const dark = useIsDark();
  return <button type="button" className={`btn-icon ${onHero ? "text-on-hero outline-on-hero" : ""}`} aria-label={dark ? "Use the light theme" : "Use the dark theme"} onClick={() => setTheme(dark ? "light" : "dark")}>{dark ? <SunIcon /> : <MoonIcon />}</button>;
}
