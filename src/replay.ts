import type { Crossing, LatLon, Track } from './types';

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

// Rider position at time tMs: binary-search the point with the greatest time
// <= tMs, then linearly interpolate to the next point. Null when tMs is before
// the first or after the last recorded point (the dot is hidden then).
export function interpolatePosition(track: Track, tMs: number): LatLon | null {
  const pts = track.points;
  if (pts.length === 0) return null;
  if (tMs < pts[0].time.getTime() || tMs > pts[pts.length - 1].time.getTime()) return null;

  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].time.getTime() <= tMs) lo = mid;
    else hi = mid - 1;
  }
  const a = pts[lo];
  if (lo >= pts.length - 1) return { lat: a.lat, lon: a.lon };
  const b = pts[lo + 1];
  const ta = a.time.getTime();
  const tb = b.time.getTime();
  const f = tb === ta ? 0 : (tMs - ta) / (tb - ta);
  return { lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon) };
}

// Crossing times ascending, for the readout's running order.
export function crossingOrder(crossings: Crossing[]): { riderId: string; timeMs: number }[] {
  return crossings
    .map((c) => ({ riderId: c.riderId, timeMs: c.time.getTime() }))
    .sort((a, b) => a.timeMs - b.timeMs);
}
