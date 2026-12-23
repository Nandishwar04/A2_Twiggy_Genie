import { useSyncExternalStore } from "react";
import { BROWSER_COLOR, THEME_COOKIE, asTheme, type Theme } from "./theme-shared";

const listeners = new Set<() => void>();
const current = () => asTheme(document.documentElement.dataset.theme);
const systemDark = () => matchMedia("(prefers-color-scheme: dark)");
const paintToolbar = () => {
  const t = current();
  const color = BROWSER_COLOR[t === "system" ? (systemDark().matches ? "dark" : "light") : t];
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = color;
};

export function setTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "system") delete root.dataset.theme; else root.dataset.theme = t;
  document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=${t === "system" ? 0 : 31_536_000}; samesite=lax`;
  paintToolbar();
  for (const f of listeners) f();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  const m = systemDark(); const changed = () => { paintToolbar(); f(); };
  m.addEventListener("change", changed);
  return () => { listeners.delete(f); m.removeEventListener("change", changed); };
};
export const useTheme = () => useSyncExternalStore(subscribe, current, (): Theme => "system");
export const useIsDark = () => useSyncExternalStore(subscribe, () => { const t = current(); return t === "dark" || (t === "system" && systemDark().matches); }, () => false);
