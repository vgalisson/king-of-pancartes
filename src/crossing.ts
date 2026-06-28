import type { Crossing, LatLon, Sign, Track } from './types';
import { pointToSegment } from './geo';
import { bearing } from './direction';

export function detectCrossing(sign: Sign, track: Track, radiusM: number): Crossing | null {
  let bestDistance = Infinity;
  let bestTimeMs = NaN;
  let bestHeading = 0;
  let bestAt: LatLon | null = null;

  for (let i = 0; i < track.points.length - 1; i++) {
    const a = track.points[i];
    const b = track.points[i + 1];
    const { distance, t } = pointToSegment(sign, a, b);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTimeMs = a.time.getTime() + t * (b.time.getTime() - a.time.getTime());
      bestHeading = bearing(a, b);
      bestAt = { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) };
    }
  }

  if (bestDistance > radiusM || Number.isNaN(bestTimeMs) || bestAt === null) return null;

  return {
    riderId: track.riderId,
    signId: sign.id,
    time: new Date(bestTimeMs),
    distance: bestDistance,
    heading: bestHeading,
    at: bestAt,
  };
}
