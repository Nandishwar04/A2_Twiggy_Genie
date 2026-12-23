import { useSyncExternalStore } from "react";

/** `onServer` is what to assume until the browser has said. */
export function useMedia(query: string, onServer: boolean) {
  return useSyncExternalStore((f) => { const m = matchMedia(query); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => matchMedia(query).matches, () => onServer);
}
/** Room for the cart beside the food. The same width as the `wide:` classes. */
export const useWide = () => useMedia("(min-width: 75rem)", true);
/** Genie covers the whole page. Everything wider docks it. The same width as `max-md:`. */
export const usePhone = () => useMedia("(max-width: 47.99rem)", false);
