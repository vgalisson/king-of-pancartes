import type { LatLon } from './types';

const R_EARTH = 6_371_000; // meters
const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversine(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Local equirectangular projection (meters) around a reference latitude.
// Accurate at the scale of a GPS track segment (tens of meters to a few km).
function toXY(p: LatLon, lat0: number): { x: number; y: number } {
  return {
    x: toRad(p.lon) * Math.cos(toRad(lat0)) * R_EARTH,
    y: toRad(p.lat) * R_EARTH,
  };
}

export function pointToSegment(
  p: LatLon,
  a: LatLon,
  b: LatLon,
): { distance: number; t: number } {
  const P = toXY(p, a.lat);
  const A = toXY(a, a.lat);
  const B = toXY(b, a.lat);
  const ABx = B.x - A.x;
  const ABy = B.y - A.y;
  const ab2 = ABx * ABx + ABy * ABy;
  let t = ab2 === 0 ? 0 : ((P.x - A.x) * ABx + (P.y - A.y) * ABy) / ab2;
  t = Math.max(0, Math.min(1, t));
  const cx = A.x + t * ABx;
  const cy = A.y + t * ABy;
  const dx = P.x - cx;
  const dy = P.y - cy;
  return { distance: Math.sqrt(dx * dx + dy * dy), t };
}
