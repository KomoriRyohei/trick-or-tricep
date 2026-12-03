import type { Place } from "./types.ts";

const round1 = (n: number) => Math.round(n * 10) / 10;
const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, 80) : undefined);
const inRange = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max;

/**
 * Keep only country, city, lat, lon. Round lat and lon to one decimal (about 10 km).
 * Anything else the caller sent is dropped. Without a country there is no place at all.
 */
export function sanitizePlace(input: unknown): Place | null {
  if (typeof input !== "object" || input === null) return null;
  const raw = input as Record<string, unknown>;
  const country = text(raw.country);
  if (!country) return null;
  const place: Place = { country };
  const city = text(raw.city);
  if (city) place.city = city;
  if (inRange(raw.lat, 90) && inRange(raw.lon, 180)) {
    place.lat = round1(raw.lat) + 0;
    place.lon = round1(raw.lon) + 0;
  }
  return place;
}

/** Great-circle distance in whole km. 0 when either side has no coordinates. */
export function km(a: Place | null, b: Place | null): number {
  if (!a || !b || a.lat === undefined || a.lon === undefined || b.lat === undefined || b.lon === undefined) return 0;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))));
}
