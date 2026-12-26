/**
 * The GPS location on a sale is typed as given (2026-12-27), so it may be coordinates, a map link or a note.
 * When it reads as a "latitude, longitude" pair, offer it as a Google Maps link. PURE.
 */
const PAIR = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

export function gpsMapsHref(text: string | null | undefined): string | null {
  const m = text ? PAIR.exec(text) : null;
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return `https://www.google.com/maps?q=${m[1]},${m[2]}`;
}
