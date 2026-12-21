/**
 * Deterministic delivery model for local development. This is NOT GPS routing:
 *   distance = great-circle km x ROAD_FACTOR
 *   travel   = distance / AVG_SPEED_KMH, rounded up, at least MIN_TRAVEL minutes
 *   ETA      = slowest dish in the cart (or the restaurant's average) + travel
 */
export const ROAD_FACTOR = 1.3;
export const AVG_SPEED_KMH = 22;
export const MIN_TRAVEL_MINUTES = 3;
export const DEFAULT_PREP_MINUTES = 20;
export const DEFAULT_DISTANCE_KM = 5;

export interface Point { lat: number; lng: number }

export const CITY_CENTRES: Record<string, Point> = {
  Hyderabad: { lat: 17.4065, lng: 78.4772 },
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Kolkata: { lat: 22.5726, lng: 88.3639 },
  Ahmedabad: { lat: 23.0225, lng: 72.5714 },
  Jaipur: { lat: 26.9124, lng: 75.7873 },
  Gurugram: { lat: 28.4595, lng: 77.0266 },
  Noida: { lat: 28.5355, lng: 77.391 },
  Kochi: { lat: 9.9312, lng: 76.2673 },
};

const CITY_ALIASES: Record<string, string> = {
  bangalore: "Bengaluru", bengaluru: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", "delhi ncr": "Delhi",
  madras: "Chennai", calcutta: "Kolkata", gurgaon: "Gurugram", poona: "Pune", cochin: "Kochi", hyd: "Hyderabad",
};

export function normaliseCity(input: string): string {
  const s = input.trim().replace(/\s+/g, " ").toLowerCase();
  const known = CITY_ALIASES[s] ?? Object.keys(CITY_CENTRES).find((c) => c.toLowerCase() === s);
  return known ?? s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** Places an address deterministically within ~3 km of the city centre. */
export function locateAddress(city: string, addressLine: string): Point | null {
  const centre = CITY_CENTRES[normaliseCity(city)];
  if (!centre) return null;
  const text = addressLine.trim().toLowerCase();
  if (!text) return centre;
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const angle = ((h & 0xffff) / 0xffff) * 2 * Math.PI;
  const km = ((h >>> 16) / 0xffff) * 3;
  return {
    lat: centre.lat + (km * Math.cos(angle)) / 111.32,
    lng: centre.lng + (km * Math.sin(angle)) / (111.32 * Math.cos((centre.lat * Math.PI) / 180)),
  };
}

export function haversineKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export interface DeliveryOrigin { lat: number | null; lng: number | null; distanceKm: number | null }

export function deliveryDistance(user: { lat: number | null; lng: number | null }, r: DeliveryOrigin) {
  if (user.lat != null && user.lng != null && r.lat != null && r.lng != null) {
    const km = haversineKm({ lat: user.lat, lng: user.lng }, { lat: r.lat, lng: r.lng }) * ROAD_FACTOR;
    return { km: Math.round(km * 10) / 10, source: "estimated" as const };
  }
  if (r.distanceKm != null) return { km: r.distanceKm, source: "dataset" as const };
  return { km: DEFAULT_DISTANCE_KM, source: "default" as const };
}

export const travelMinutes = (km: number) => Math.max(MIN_TRAVEL_MINUTES, Math.ceil((km / AVG_SPEED_KMH) * 60));

/** Dishes cook in parallel, so the slowest one sets the preparation time. */
export function prepMinutes(dishPreps: (number | null)[], restaurantAvg: number | null): number {
  const fallback = restaurantAvg ?? DEFAULT_PREP_MINUTES;
  return dishPreps.length ? Math.max(...dishPreps.map((p) => p ?? fallback)) : fallback;
}
