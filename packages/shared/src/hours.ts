export interface Hours { active: boolean; isOpen: boolean; opensAtMin: number | null; closesAtMin: number | null }

/** Minutes since midnight in India, independent of the server's timezone. */
export function istMinutes(now: Date): number {
  const m = Math.floor(now.getTime() / 60000) + 330;
  return ((m % 1440) + 1440) % 1440;
}

/**
 * Open means: listed, marked open, and (if hours are known) inside them. The opening minute is
 * included and the closing minute is not: 10:00-23:00 accepts orders from 10:00:00 to 22:59:59.
 * Hours that end before they start run past midnight. Without hours, `isOpen` alone decides.
 */
export function isRestaurantOpen(r: Hours, now: Date): boolean {
  if (!r.active || !r.isOpen) return false;
  const { opensAtMin: o, closesAtMin: c } = r;
  if (o == null || c == null || o === c) return true;
  const t = istMinutes(now);
  return o < c ? t >= o && t < c : t >= o || t < c;
}

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "18:00-02:00" in IST, or null when the hours are not known. */
export const formatHours = ({ opensAtMin: o, closesAtMin: c }: Pick<Hours, "opensAtMin" | "closesAtMin">) =>
  o == null || c == null ? null : o === c ? "00:00-24:00" : `${clock(o)}-${clock(c)}`;

/** MARKED_CLOSED is the restaurant's own switch; OUTSIDE_HOURS will pass when it next opens. */
export const closedReason = (r: Hours, now: Date): "MARKED_CLOSED" | "OUTSIDE_HOURS" | null =>
  isRestaurantOpen(r, now) ? null : r.active && r.isOpen ? "OUTSIDE_HOURS" : "MARKED_CLOSED";

/**
 * Reads one daily period such as "18:00-02:00" or "9 am to 11 pm". Returns null for anything
 * else, including several periods or a bare "9-5", because a wrong guess would be invented hours.
 */
export function parseHours(value: string): Pick<Hours, "opensAtMin" | "closesAtMin"> | null {
  const m = /^\s*(.+?)\s*(?:-|–|—|\bto\b)\s*(.+?)\s*$/i.exec(value);
  if (!m || ![m[1]!, m[2]!].every((s) => /:|[ap]\.?m/i.test(s))) return null;
  const opensAtMin = parseClock(m[1]);
  const closesAtMin = parseClock(m[2]);
  if (opensAtMin === null || closesAtMin === null) return null;
  // Equal times only make sense when written as a full day.
  if (opensAtMin === closesAtMin && !(opensAtMin === 0 && /^24:00/.test(m[2]!))) return null;
  return { opensAtMin, closesAtMin };
}

/** "10:30", "9 pm", "22", "10:00 AM" -> minutes, or null when unparseable. */
export function parseClock(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value >= 0 && value <= 24 ? Math.round(value * 60) % 1440 : null;
  }
  if (typeof value !== "string") return null;
  const m = /^\s*(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*([ap])?\.?m?\.?\s*$/i.exec(value);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.toLowerCase();
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return (h * 60 + min) % 1440;
}
