import { useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { DIETS, type Diet } from "@twiggy/shared";
import { NO_EXTRA, type Extra } from "./limits";

export type Place = { view: "discover" } | { view: "restaurant"; id: string; extra: Extra } | { view: "order" };

/**
 * Which screen is showing, kept in the address so that Back, reload and links work. The page itself is never left: moving between real
 * routes would end the conversation and Voice Mode. Restrictions are in the address too, and can only make a menu stricter.
 */
export function usePlace() {
  const q = useSearchParams();
  const text = q.toString();
  const place = useMemo((): Place => {
    const p = new URLSearchParams(text);
    const id = p.get("restaurant"); const diet = p.get("diet");
    if (id) return { view: "restaurant", id, extra: { diet: DIETS.includes(diet as Diet) ? (diet as Diet) : null, avoid: (p.get("avoid") ?? "").split(",").filter(Boolean).slice(0, 30) } };
    return p.get("view") === "order" ? { view: "order" } : { view: "discover" };
  }, [text]);
  const go = useCallback((to: Place) => {
    const p = new URLSearchParams();
    if (to.view === "order") p.set("view", "order");
    if (to.view === "restaurant") { const e = to.extra ?? NO_EXTRA; p.set("restaurant", to.id); if (e.diet) p.set("diet", e.diet); if (e.avoid.length) p.set("avoid", e.avoid.join(",")); }
    const next = p.toString();
    if (next !== window.location.search.slice(1)) window.history.pushState(null, "", next ? `?${next}` : window.location.pathname);
  }, []);
  return { place, go };
}
