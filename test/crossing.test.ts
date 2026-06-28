import { describe, it, expect } from 'vitest';
import { detectCrossing } from '../src/crossing';
import type { Sign, Track } from '../src/types';
import { bearing } from '../src/direction';

// A track heading due north along lon=-1.6, one point every 10 s.
const track: Track = {
  riderId: 'r1', riderName: 'Alice',
  points: [
    { lat: 48.1000, lon: -1.6, time: new Date('2026-06-28T08:00:00Z') },
    { lat: 48.1010, lon: -1.6, time: new Date('2026-06-28T08:00:10Z') },
    { lat: 48.1020, lon: -1.6, time: new Date('2026-06-28T08:00:20Z') },
  ],
};

const signOnRoute: Sign = { id: 's1', lat: 48.1015, lon: -1.6, type: 'city', source: 'osm' };
const signFarAway: Sign = { id: 's2', lat: 48.5000, lon: -1.6, type: 'city', source: 'osm' };

describe('detectCrossing', () => {
  it('detects a sign on the route within the radius', () => {
    const c = detectCrossing(signOnRoute, track, 30);
    expect(c).not.toBeNull();
    expect(c!.riderId).toBe('r1');
    expect(c!.signId).toBe('s1');
    expect(c!.distance).toBeLessThan(5);
  });

  it('interpolates the time at the closest approach (halfway in the 2nd segment ⇒ ~08:00:15)', () => {
    const c = detectCrossing(signOnRoute, track, 30)!;
    expect(c.time.toISOString()).toBe('2026-06-28T08:00:15.000Z');
  });

  it('returns null for a sign far from the route', () => {
    expect(detectCrossing(signFarAway, track, 30)).toBeNull();
  });

  it('returns null for a too-tight radius even if the route passes near', () => {
    const offset: Sign = { id: 's3', lat: 48.1015, lon: -1.5990, type: 'city', source: 'osm' }; // ~74 m east
    expect(detectCrossing(offset, track, 30)).toBeNull();
    expect(detectCrossing(offset, track, 100)).not.toBeNull();
  });

  it('returns null for a single-point track (no segments)', () => {
    const single: Track = { riderId: 'r2', riderName: 'Bob', points: [track.points[0]] };
    expect(detectCrossing(signOnRoute, single, 30)).toBeNull();
  });

  it('reports the rider heading and closest point at the crossing', () => {
    const c = detectCrossing(signOnRoute, track, 30)!;
    // track runs due north along lon -1.6
    expect(c.heading).toBeCloseTo(0, 0);
    expect(c.at.lon).toBeCloseTo(-1.6, 4);
    expect(c.at.lat).toBeCloseTo(48.1015, 3);
    // heading equals the bearing of the closest segment
    expect(c.heading).toBeCloseTo(bearing(track.points[1], track.points[2]), 5);
  });
});
