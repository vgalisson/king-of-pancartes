import type { Crossing, GeoPoint, LatLon, Track } from './types';
import { haversine } from './geo';

export type ReplayWindow = { startMs: number; endMs: number };

// Window = [earliest crossing − leadIn, latest crossing + tail], each clamped to
// the union time-range of all track points so the scrubber never covers an
// instant with no rider on screen. `crossings` is non-empty for a contested sign.
export function replayWindow(
  crossings: Crossing[],
  tracks: Track[],
  leadInMs: number,
  tailMs: number,
): ReplayWindow {
  const times = crossings.map((c) => c.time.getTime());
  const first = Math.min(...times);
  const last = Math.max(...times);

  let minPt = Infinity;
  let maxPt = -Infinity;
  for (const t of tracks) {
    for (const p of t.points) {
      const ms = p.time.getTime();
      if (ms < minPt) minPt = ms;
      if (ms > maxPt) maxPt = ms;
    }
  }

  return {
    startMs: Math.max(first - leadInMs, minPt),
    endMs: Math.min(last + tailMs, maxPt),
  };
}

// Index of the point with the greatest time <= tMs (binary search). Null when
// tMs is before the first or after the last recorded point.
function segmentIndex(pts: GeoPoint[], tMs: number): number | null {
  if (pts.length === 0) return null;
  if (tMs < pts[0].time.getTime() || tMs > pts[pts.length - 1].time.getTime()) return null;

  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].time.getTime() <= tMs) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// Rider position at time tMs: locate the surrounding samples and linearly
// interpolate between them. Null when tMs is outside the recorded range (the
// dot is hidden then).
export function interpolatePosition(track: Track, tMs: number): LatLon | null {
  const pts = track.points;
  const i = segmentIndex(pts, tMs);
  if (i === null) return null;
  const a = pts[i];
  if (i >= pts.length - 1) return { lat: a.lat, lon: a.lon };
  const b = pts[i + 1];
  const ta = a.time.getTime();
  const tb = b.time.getTime();
  const f = tb === ta ? 0 : (tMs - ta) / (tb - ta);
  return { lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon) };
}

// Speed (km/h) over the track segment containing tMs — distance between the two
// surrounding samples divided by their time gap. Null when tMs is outside the
// range or the segment has no positive duration.
export function speedKmh(track: Track, tMs: number): number | null {
  const pts = track.points;
  const idx = segmentIndex(pts, tMs);
  if (idx === null || pts.length < 2) return null;
  const i = Math.min(idx, pts.length - 2); // at the final sample, use the last segment
  const a = pts[i];
  const b = pts[i + 1];
  const dtSec = (b.time.getTime() - a.time.getTime()) / 1000;
  if (dtSec <= 0) return null;
  return (haversine(a, b) / dtSec) * 3.6;
}

// Crossing times ascending, for the readout's running order.
export function crossingOrder(crossings: Crossing[]): { riderId: string; timeMs: number }[] {
  return crossings
    .map((c) => ({ riderId: c.riderId, timeMs: c.time.getTime() }))
    .sort((a, b) => a.timeMs - b.timeMs);
}
