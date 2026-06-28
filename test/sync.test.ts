import { describe, it, expect } from 'vitest';
import { estimateClockOffsetMs, synchronizeTracks } from '../src/sync';
import type { Track } from '../src/types';

// A straight eastbound path of `n` points, one per second from `startMs`,
// stepping ~7m east each second. timeShiftMs offsets every timestamp.
function line(riderId: string, n: number, startMs: number, timeShiftMs = 0, stepLon = 0.0001): Track {
  const points = [];
  for (let i = 0; i < n; i++) {
    points.push({ lat: 48.1, lon: -1.6 + i * stepLon, time: new Date(startMs + i * 1000 + timeShiftMs) });
  }
  return { riderId, riderName: riderId, points };
}

describe('estimateClockOffsetMs', () => {
  it('recovers a constant clock offset between two co-located tracks', () => {
    const ref = line('ref', 100, 0);
    const shifted = line('r', 100, 0, 5000); // same places, 5s later on the clock
    const offset = estimateClockOffsetMs(shifted, ref);
    expect(offset).not.toBeNull();
    expect(Math.round(offset! / 1000)).toBe(5); // track.t - ref.t ≈ +5s
  });

  it('returns null when the tracks never share a location', () => {
    const ref = line('ref', 100, 0);
    const far: Track = {
      riderId: 'far', riderName: 'far',
      points: ref.points.map((p) => ({ lat: p.lat + 1, lon: p.lon + 1, time: p.time })), // ~150km away
    };
    expect(estimateClockOffsetMs(far, ref)).toBeNull();
  });
});

describe('synchronizeTracks', () => {
  it('aligns every rider onto the densest track\'s clock', () => {
    const dense = line('dense', 200, 0);          // reference (most points)
    // Same road and speed, sampled every 4th point, with a +8s clock skew.
    const sparse: Track = {
      riderId: 'sparse', riderName: 'sparse',
      points: dense.points.filter((_, i) => i % 4 === 0).map((p) => ({ ...p, time: new Date(p.time.getTime() + 8000) })),
    };
    const { tracks, syncs } = synchronizeTracks([sparse, dense]);

    const ref = syncs.find((s) => s.riderId === 'dense')!;
    expect(ref.reference).toBe(true);
    expect(ref.appliedMs).toBe(0);

    const adj = syncs.find((s) => s.riderId === 'sparse')!;
    expect(adj.matched).toBe(true);
    expect(Math.round(adj.appliedMs / 1000)).toBe(-8); // shift sparse back 8s to match the reference

    // After syncing, the same location should carry (near-)equal timestamps.
    const syncedSparse = tracks.find((t) => t.riderId === 'sparse')!;
    const off = estimateClockOffsetMs(syncedSparse, dense)!;
    expect(Math.abs(off)).toBeLessThan(1500);
  });

  it('leaves a non-overlapping rider untouched and flags it unmatched', () => {
    const dense = line('dense', 200, 0);
    const far: Track = {
      riderId: 'far', riderName: 'far',
      points: dense.points.slice(0, 30).map((p) => ({ lat: p.lat + 1, lon: p.lon + 1, time: p.time })),
    };
    const { tracks, syncs } = synchronizeTracks([dense, far]);
    const s = syncs.find((x) => x.riderId === 'far')!;
    expect(s.matched).toBe(false);
    expect(s.appliedMs).toBe(0);
    // timestamps unchanged
    const syncedFar = tracks.find((t) => t.riderId === 'far')!;
    expect(syncedFar.points[0].time.getTime()).toBe(far.points[0].time.getTime());
  });

  it('is a no-op for a single track', () => {
    const only = line('solo', 50, 0);
    const { syncs } = synchronizeTracks([only]);
    expect(syncs).toHaveLength(1);
    expect(syncs[0].reference).toBe(true);
    expect(syncs[0].appliedMs).toBe(0);
  });
});
