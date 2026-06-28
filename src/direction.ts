import type { LatLon } from './types';

const toRad = (deg: number) => (deg * Math.PI) / 180;

export function bearing(a: LatLon, b: LatLon): number {
  const phi1 = toRad(a.lat);
  const phi2 = toRad(b.lat);
  const dLon = toRad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Unit heading vector (east, north) and the sign→target vector in local meters.
function headingVec(headingDeg: number): { x: number; y: number } {
  return { x: Math.sin(toRad(headingDeg)), y: Math.cos(toRad(headingDeg)) };
}
function localVec(from: LatLon, to: LatLon): { x: number; y: number } {
  const latRef = toRad(from.lat);
  return {
    x: toRad(to.lon - from.lon) * Math.cos(latRef), // east
    y: toRad(to.lat - from.lat),                    // north
  };
}

export function classifyDirection(
  headingDeg: number,
  signPos: LatLon,
  centre: LatLon,
  ambiguityCos = 0.17,
): 'entering' | 'leaving' | 'ambiguous' {
  const h = headingVec(headingDeg);
  const c = localVec(signPos, centre);
  const len = Math.hypot(c.x, c.y);
  if (len < 1e-12) return 'ambiguous';
  const cos = (h.x * c.x + h.y * c.y) / len; // h is unit length
  if (cos > ambiguityCos) return 'entering';
  if (cos < -ambiguityCos) return 'leaving';
  return 'ambiguous';
}

export function sideOfRoad(headingDeg: number, fromPos: LatLon, signPos: LatLon): 'left' | 'right' {
  const h = headingVec(headingDeg);
  const d = localVec(fromPos, signPos);
  const crossZ = h.x * d.y - h.y * d.x; // >0 left, <0 right (x=east, y=north)
  // Note: a sign exactly on the path (crossZ === 0) resolves to 'left' and is
  // therefore NOT treated as a right-side disambiguation signal in dedupeSameEdge.
  return crossZ < 0 ? 'right' : 'left';
}
