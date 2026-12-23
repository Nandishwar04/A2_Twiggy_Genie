import { istMinutes, type RestaurantView } from "@twiggy/shared";

type Place = Pick<RestaurantView, "is_open" | "closed_reason" | "open_hours">;
const opens = (r: Place) => (!r.is_open && r.closed_reason === "OUTSIDE_HOURS" ? (/^(\d\d):(\d\d)-/.exec(r.open_hours ?? "")) : null);
const clock = (m: number) => `${m % 720 < 60 ? 12 : Math.floor((m % 720) / 60)}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""} ${m < 720 ? "am" : "pm"}`;

/** Only says when a restaurant opens if its hours are known; one that switched itself off gives no time. */
export function openingText(r: Place): string {
  if (r.is_open) return "Open now";
  const m = opens(r);
  return m ? `Closed, opens ${clock(Number(m[1]) * 60 + Number(m[2]))}` : "Not taking orders";
}
/** The next time any of these opens, or null when none of them says. */
export function nextOpening(places: Place[], now: Date): string | null {
  const t = istMinutes(now);
  const waits = places.flatMap((r) => { const m = opens(r); if (!m) return []; const at = Number(m[1]) * 60 + Number(m[2]); return [{ at, wait: (at - t + 1440) % 1440 }]; });
  waits.sort((a, b) => a.wait - b.wait);
  return waits[0] ? clock(waits[0].at) : null;
}
