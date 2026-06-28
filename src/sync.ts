import type { Track } from './types';
import { haversine } from './geo';

// Different GPS devices log slightly different clocks (often the device system
// clock rather than satellite time), so a few-to-15s skew between riders is
// common. That skew swamps real sprint margins. We remove it by aligning every
// rider onto one reference clock, estimating each rider's offset from the points
// where two riders were physically in the same place.

const MATCH_RADIUS_M = 20;   // two points this close are treated as the same location
const MIN_MATCHES = 10;      // fewer co-located matches than this → can't trust the estimate
const MAX_SAMPLES = 300;     // cap points scanned per rider to keep matching fast

export type RiderSync = {
  riderId: string;
  appliedMs: number;   // shift added to this rider's timestamps to reach the reference clock
  reference: boolean;  // true for the reference rider (appliedMs always 0)
  matched: boolean;    // false when no spatial overlap let us estimate an offset
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

// Median of (track.t − reference.t) over points where the two tracks coincide
// spatially. Robust to real riding gaps (regroups, stops, lead swaps): those
// move individual diffs but not the median baseline. Null if too few matches.
export function estimateClockOffsetMs(track: Track, reference: Track): number | null {
  if (track.points.length === 0 || reference.points.length === 0) return null;

  const step = Math.max(1, Math.floor(track.points.length / MAX_SAMPLES));
  const diffs: number[] = [];
  for (let i = 0; i < track.points.length; i += step) {
    const p = track.points[i];
    let bestDist = Infinity;
    let bestRefMs = 0;
    for (const r of reference.points) {
      const d = haversine(p, r);
      if (d < bestDist) {
        bestDist = d;
        bestRefMs = r.time.getTime();
      }
    }
    if (bestDist <= MATCH_RADIUS_M) diffs.push(p.time.getTime() - bestRefMs);
  }

  if (diffs.length < MIN_MATCHES) return null;
  return median(diffs);
}

function shiftTrack(track: Track, deltaMs: number): Track {
  if (deltaMs === 0) return track;
  return {
    ...track,
    points: track.points.map((p) => ({ ...p, time: new Date(p.time.getTime() + deltaMs) })),
  };
}

// Align every rider onto the densest track's clock. The densest track is the
// reference (most points → finest matching resolution). Each other rider is
// shifted by −offset so its co-located timestamps match the reference; riders
// with no spatial overlap are left untouched and flagged unmatched.
export function synchronizeTracks(tracks: Track[]): { tracks: Track[]; syncs: RiderSync[] } {
  if (tracks.length === 0) return { tracks, syncs: [] };

  const reference = tracks.reduce((best, t) => (t.points.length > best.points.length ? t : best));

  const outTracks: Track[] = [];
  const syncs: RiderSync[] = [];
  for (const track of tracks) {
    if (track.riderId === reference.riderId) {
      outTracks.push(track);
      syncs.push({ riderId: track.riderId, appliedMs: 0, reference: true, matched: true });
      continue;
    }
    const offset = estimateClockOffsetMs(track, reference);
    if (offset === null) {
      outTracks.push(track);
      syncs.push({ riderId: track.riderId, appliedMs: 0, reference: false, matched: false });
      continue;
    }
    const applied = -offset; // subtract the rider's lead/lag to land on the reference clock
    outTracks.push(shiftTrack(track, applied));
    syncs.push({ riderId: track.riderId, appliedMs: applied, reference: false, matched: true });
  }
  return { tracks: outTracks, syncs };
}
