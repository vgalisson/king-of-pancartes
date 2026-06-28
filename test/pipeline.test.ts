import { describe, it, expect } from 'vitest';
import { computeResults, orderByTime } from '../src/pipeline';
import { DEFAULT_SCORING, DEFAULT_RADIUS_M } from '../src/types';
import type { Track, Sign } from '../src/types';

// Two riders going north on lon=-1.6; Alice is ahead of Bob in time.
const alice: Track = {
  riderId: 'alice', riderName: 'Alice',
  points: [
    { lat: 48.1000, lon: -1.6, time: new Date('2026-06-28T08:00:00Z') },
    { lat: 48.1020, lon: -1.6, time: new Date('2026-06-28T08:00:20Z') },
  ],
};
const bob: Track = {
  riderId: 'bob', riderName: 'Bob',
  points: [
    { lat: 48.1000, lon: -1.6, time: new Date('2026-06-28T08:00:10Z') },
    { lat: 48.1020, lon: -1.6, time: new Date('2026-06-28T08:00:30Z') },
  ],
};
const earlySign: Sign = { id: 'early', lat: 48.1005, lon: -1.6, type: 'city', source: 'osm' };
const lateSign: Sign = { id: 'late', lat: 48.1018, lon: -1.6, type: 'region', source: 'osm' };
const offRouteSign: Sign = { id: 'off', lat: 48.9, lon: -1.6, type: 'city', source: 'osm' };

describe('computeResults', () => {
  it('resolves each sign with the earliest rider winning', () => {
    const results = computeResults([alice, bob], [earlySign, lateSign, offRouteSign], DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const early = results.find((r) => r.sign.id === 'early')!;
    expect(early.status).toBe('decided');
    expect(early.winnerId).toBe('alice');
    expect(early.crossings).toHaveLength(2);

    const off = results.find((r) => r.sign.id === 'off')!;
    expect(off.status).toBe('no-contest');
    expect(off.crossings).toHaveLength(0);
  });
});

describe('orderByTime', () => {
  it('orders by earliest crossing and pushes no-contest signs last', () => {
    const results = computeResults([alice, bob], [lateSign, earlySign, offRouteSign], DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const ordered = orderByTime(results);
    expect(ordered[0].sign.id).toBe('early');
    expect(ordered[1].sign.id).toBe('late');
    expect(ordered[2].sign.id).toBe('off'); // no-contest last
  });
});
