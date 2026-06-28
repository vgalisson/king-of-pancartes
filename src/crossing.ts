import type { Crossing, Sign, Track } from './types';
import { pointToSegment } from './geo';

export function detectCrossing(sign: Sign, track: Track, radiusM: number): Crossing | null {
  let bestDistance = Infinity;
  let bestTimeMs = NaN;

  for (let i = 0; i < track.points.length - 1; i++) {
    const a = track.points[i];
    const b = track.points[i + 1];
    const { distance, t } = pointToSegment(sign, a, b);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTimeMs = a.time.getTime() + t * (b.time.getTime() - a.time.getTime());
    }
  }

  if (bestDistance > radiusM || Number.isNaN(bestTimeMs)) return null;

  return {
    riderId: track.riderId,
    signId: sign.id,
    time: new Date(bestTimeMs),
    distance: bestDistance,
  };
}
