import { useCallback, useEffect, useRef, useState } from "react";
import type { Diet, SearchResult, UserView } from "@twiggy/shared";
import { errorText, tool } from "./client";

export interface Filters { query: string; cuisine: string; diet: Diet | ""; max_total: string; max_eta_minutes: string; spicy: boolean; top: boolean; sort: "relevance" | "price" | "eta" | "rating" }
export const NO_FILTERS: Filters = { query: "", cuisine: "", diet: "", max_total: "", max_eta_minutes: "", spicy: false, top: false, sort: "relevance" };
export const isFiltered = (f: Filters) => JSON.stringify(f) !== JSON.stringify(NO_FILTERS);
/** The most dishes that the search tool returns at once. */
const LIMIT = 30;

export interface Found { open: SearchResult; /** The same search among restaurants that are closed now. Their dishes cannot be ordered. */ closed: SearchResult["results"] }

/** What the discovery page shows. Kept above the page, so that coming back from a menu shows the same search again. */
export function useDiscovery(user: UserView) {
  const [filters, setFilters] = useState(NO_FILTERS);
  /** The filters that `found` answers, or that are being looked up. */
  const [asked, setAsked] = useState(NO_FILTERS);
  const [found, setFound] = useState<Found | null>(null);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const last = useRef(0);

  const search = useCallback(async (f: Filters) => {
    const mine = ++last.current;
    setFilters(f); setAsked(f); setBusy(true); setError("");
    const args = {
      ...(f.query.trim() ? { query: f.query.trim() } : {}), ...(f.cuisine ? { cuisine: f.cuisine } : {}), ...(f.diet ? { diet: f.diet } : {}),
      ...(Number(f.max_total) > 0 ? { max_total: Number(f.max_total) } : {}), ...(Number(f.max_eta_minutes) > 0 ? { max_eta_minutes: Number(f.max_eta_minutes) } : {}),
      ...(f.spicy ? { min_spice: 2 } : {}), ...(f.top ? { min_rating: 4 } : {}), sort: f.sort, limit: LIMIT,
    };
    try {
      // Asked separately, because closed restaurants would otherwise take the place of ones that can deliver.
      const [open, all] = await Promise.all([tool<SearchResult>("search_restaurants", args), tool<SearchResult>("search_restaurants", { ...args, include_closed: true })]);
      if (mine !== last.current) return;
      setFound({ open, closed: all.results.filter((r) => !r.is_open) });
      if (!isFiltered(f)) setCuisines([...new Set([...open.results, ...all.results].flatMap((r) => r.cuisines))].sort());
    } catch (e) { if (mine === last.current) { setFound(null); setError(errorText(e)); } } finally { if (mine === last.current) setBusy(false); }
  }, []);
  // What may be shown depends on the profile, so a changed profile starts again.
  useEffect(() => { void search(NO_FILTERS); }, [search, user]);
  return { filters, setFilters, asked, found, cuisines, busy, error, search };
}
export type Discovery = ReturnType<typeof useDiscovery>;
