import { describe, it, expect } from 'vitest';
import { haversine, pointToSegment } from '../src/geo';

describe('haversine', () => {
  it('is ~111.2 km per degree of latitude', () => {
    const d = haversine({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
  });

  it('is zero for identical points', () => {
    expect(haversine({ lat: 48.1, lon: -1.6 }, { lat: 48.1, lon: -1.6 })).toBe(0);
  });
});

describe('pointToSegment', () => {
  const a = { lat: 48.0, lon: -1.6 };
  const b = { lat: 48.0, lon: -1.5 }; // ~7.4 km east of a, same latitude

  it('projects onto the midpoint (t≈0.5) for a point above the middle', () => {
    const mid = { lat: 48.001, lon: -1.55 };
    const r = pointToSegment(mid, a, b);
    expect(r.t).toBeGreaterThan(0.45);
    expect(r.t).toBeLessThan(0.55);
    expect(r.distance).toBeGreaterThan(90);   // ~111 m north
    expect(r.distance).toBeLessThan(130);
  });

  it('clamps t to 0 when the closest point is before the start', () => {
    const before = { lat: 48.0, lon: -1.7 };
    expect(pointToSegment(before, a, b).t).toBe(0);
  });

  it('clamps t to 1 when the closest point is past the end', () => {
    const after = { lat: 48.0, lon: -1.4 };
    expect(pointToSegment(after, a, b).t).toBe(1);
  });

  it('handles a degenerate (zero-length) segment', () => {
    const r = pointToSegment({ lat: 48.001, lon: -1.6 }, a, a);
    expect(r.t).toBe(0);
    expect(r.distance).toBeGreaterThan(90);
  });
});
