import { describe, it, expect } from 'vitest';
import { replayWindow, interpolatePosition, crossingOrder, speedKmh } from '../src/replay';
import { haversine } from '../src/geo';
import type { Crossing, Track } from '../src/types';

const track = (riderId: string, pts: [number, number, number][]): Track => ({
  riderId, riderName: riderId,
  points: pts.map(([lat, lon, ms]) => ({ lat, lon, time: new Date(ms) })),
});
const crossing = (riderId: string, ms: number): Crossing =>
  ({ riderId, signId: 's', time: new Date(ms), distance: 0, heading: 0, at: { lat: 0, lon: 0 } });

describe('replayWindow', () => {
  const tracks = [track('a', [[0, 0, 0], [0, 0, 300_000]])]; // data spans 0..300s

  it('spans earliest crossing − lead-in to latest crossing + tail', () => {
    const w = replayWindow([crossing('a', 100_000), crossing('b', 120_000)], tracks, 30_000, 5_000);
    expect(w.startMs).toBe(70_000);
    expect(w.endMs).toBe(125_000);
  });

  it('clamps to the available GPS range', () => {
    const w = replayWindow([crossing('a', 100_000)], tracks, 200_000, 500_000);
    expect(w.startMs).toBe(0);       // 100k − 200k = −100k → clamp to 0
    expect(w.endMs).toBe(300_000);   // 100k + 500k → clamp to 300k
  });

  it('handles a lone crossing (earliest = latest)', () => {
    const w = replayWindow([crossing('a', 100_000)], tracks, 10_000, 5_000);
    expect(w.startMs).toBe(90_000);
    expect(w.endMs).toBe(105_000);
  });
});

describe('interpolatePosition', () => {
  const t = track('a', [[48.0, -1.0, 0], [48.0, -0.998, 1000]]); // +0.002 lon over 1s

  it('lerps to the segment midpoint', () => {
    const p = interpolatePosition(t, 500)!;
    expect(p.lat).toBeCloseTo(48.0, 9);
    expect(p.lon).toBeCloseTo(-0.999, 9);
  });

  it('returns the exact sample when t hits a point', () => {
    expect(interpolatePosition(t, 0)).toEqual({ lat: 48.0, lon: -1.0 });
  });

  it('returns null outside the recorded range', () => {
    expect(interpolatePosition(t, -1)).toBeNull();
    expect(interpolatePosition(t, 1001)).toBeNull();
  });
});

describe('crossingOrder', () => {
  it('sorts crossings ascending by time', () => {
    const order = crossingOrder([crossing('b', 200), crossing('a', 100)]);
    expect(order.map((o) => o.riderId)).toEqual(['a', 'b']);
    expect(order[0].timeMs).toBe(100);
  });
});

describe('speedKmh', () => {
  const t = track('a', [[48.0, -1.0, 0], [48.0, -0.99, 10_000]]); // one 10s segment

  it('reports the segment speed in km/h (distance / time)', () => {
    const expected = (haversine({ lat: 48, lon: -1 }, { lat: 48, lon: -0.99 }) / 10) * 3.6;
    expect(speedKmh(t, 5_000)).toBeCloseTo(expected, 6);
  });

  it('returns null outside the recorded range', () => {
    expect(speedKmh(t, -1)).toBeNull();
    expect(speedKmh(t, 10_001)).toBeNull();
  });

  it('returns null for a single-point track', () => {
    expect(speedKmh(track('a', [[48, -1, 0]]), 0)).toBeNull();
  });
});
