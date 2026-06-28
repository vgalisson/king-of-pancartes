import { describe, it, expect } from 'vitest';
import { computeResults, orderByTime } from '../src/pipeline';
import { DEFAULT_SCORING, DEFAULT_RADIUS_M } from '../src/types';
import type { Track, Sign, Place } from '../src/types';
import { sideOfRoad } from '../src/direction';

// Riders going NORTH (entering a town whose centre is to the north).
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
const townSign: Sign = { id: 'town', lat: 48.1010, lon: -1.6, type: 'city', name: 'Northville', source: 'osm' };
const places: Place[] = [{ name: 'Northville', lat: 48.20, lon: -1.6 }]; // centre north of the sign

describe('computeResults — entry only', () => {
  it('scores the entry (northbound toward the centre); earliest rider wins', () => {
    const results = computeResults([alice, bob], [townSign], places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const r = results.find((x) => x.sign.id === 'town')!;
    expect(r.status).toBe('decided');
    expect(r.winnerId).toBe('alice');
    expect(r.lowConfidence).toBe(false);
  });

  it('does NOT score a rider who is leaving (heading away from the centre)', () => {
    const leaving: Track = {
      riderId: 'carol', riderName: 'Carol',
      points: [
        { lat: 48.1020, lon: -1.6, time: new Date('2026-06-28T08:00:00Z') },
        { lat: 48.1000, lon: -1.6, time: new Date('2026-06-28T08:00:20Z') }, // heading south = away
      ],
    };
    const results = computeResults([leaving], [townSign], places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const r = results.find((x) => x.sign.id === 'town')!;
    expect(r.status).toBe('no-contest');
    expect(r.crossings).toHaveLength(0);
    expect(r.crossed).toBe(true); // physically passed it (while leaving), unlike a never-passed sign
  });

  it('marks contested and never-passed signs distinctly via `crossed`', () => {
    const offRouteSign: Sign = { id: 'off', lat: 48.9, lon: -1.6, type: 'city', name: 'Far', source: 'osm' };
    const results = computeResults([alice, bob], [townSign, offRouteSign], places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    expect(results.find((x) => x.sign.id === 'town')!.crossed).toBe(true);  // entered
    expect(results.find((x) => x.sign.id === 'off')!.crossed).toBe(false);  // never came near
  });

  it('flags low-confidence when the town centre cannot be resolved', () => {
    const results = computeResults([alice], [townSign], [], DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const r = results.find((x) => x.sign.id === 'town')!;
    expect(r.lowConfidence).toBe(true);
    expect(r.winnerId).toBe('alice'); // assumed entry, not dropped
  });

  it('collapses two same-pole signs (≤5m, same town) into one sprint', () => {
    const poleA: Sign = { id: 'p1', lat: 48.1010, lon: -1.6, type: 'city', name: 'Northville', source: 'osm' };
    const poleB: Sign = { id: 'p2', lat: 48.10101, lon: -1.6, type: 'city', name: 'Northville', source: 'osm' }; // ~1m away
    const results = computeResults([alice], [poleA, poleB], places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const scored = results.filter((r) => r.winnerId !== null);
    expect(scored).toHaveLength(1); // not two
  });
});

describe('computeResults — same-edge pair (opposite sides of road)', () => {
  // Rider heading north along lon -1.6. Two signs at the same town edge:
  // entry sign slightly EAST (right), exit sign slightly WEST (left), both same town, ~15m apart.
  const rider: Track = {
    riderId: 'alice', riderName: 'Alice',
    points: [
      { lat: 48.1000, lon: -1.6, time: new Date('2026-06-28T08:00:00Z') },
      { lat: 48.1030, lon: -1.6, time: new Date('2026-06-28T08:00:30Z') },
    ],
  };
  const entryRight: Sign = { id: 'entry', lat: 48.1015, lon: -1.59990, type: 'city', name: 'Northville', source: 'osm' };
  const exitLeft: Sign = { id: 'exit', lat: 48.1015, lon: -1.60010, type: 'city', name: 'Northville', source: 'osm' };
  const places: Place[] = [{ name: 'Northville', lat: 48.20, lon: -1.6 }];

  it('keeps only the right-side (entry) sign as the scored sprint', () => {
    const results = computeResults([rider], [entryRight, exitLeft], places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const scored = results.filter((r) => r.winnerId !== null);
    expect(scored).toHaveLength(1);
    expect(scored[0].sign.id).toBe('entry');
    // sanity: the exit sign really is on the left for this heading
    expect(sideOfRoad(0, { lat: 48.1015, lon: -1.6 }, exitLeft)).toBe('left');
  });

  it('does NOT drop a lone sign even if it reads as left-of-path', () => {
    const results = computeResults([rider], [exitLeft], places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const scored = results.filter((r) => r.winnerId !== null);
    expect(scored).toHaveLength(1); // lone sign survives regardless of side
  });
});

describe('computeResults — lowConfidence is per-sign', () => {
  it('flags a no-contest sign whose town centre is unresolvable as low-confidence', () => {
    // Sign far off every rider's route (no crossing) in a town with no place match
    // and fewer than 3 signs → centre is null → must still report lowConfidence.
    const offRouteSign: Sign = { id: 'lonely', lat: 48.9, lon: -1.6, type: 'city', name: 'Nowhere', source: 'osm' };
    const results = computeResults([alice], [offRouteSign], [], DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const r = results.find((x) => x.sign.id === 'lonely')!;
    expect(r.status).toBe('no-contest');
    expect(r.lowConfidence).toBe(true);
  });

  it('keeps a clearly-entered sign low-confidence false even when another sign in a different, centreless town is low-confidence', () => {
    // townSign: alice clearly enters northbound toward the known centre → not low-confidence.
    // centreless: a sign in a town with no place match → low-confidence, but that
    // flag must NOT leak onto townSign.
    const centreless: Sign = { id: 'centreless', lat: 48.9, lon: -1.6, type: 'city', name: 'Othertown', source: 'osm' };
    const someplaces: Place[] = [{ name: 'Northville', lat: 48.20, lon: -1.6 }]; // Othertown unresolved
    const results = computeResults([alice], [townSign, centreless], someplaces, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const clear = results.find((x) => x.sign.id === 'town')!;
    const flagged = results.find((x) => x.sign.id === 'centreless')!;
    expect(clear.lowConfidence).toBe(false);
    expect(flagged.lowConfidence).toBe(true);
  });
});

describe('computeResults — integration: collapse then same-edge dedup compose correctly', () => {
  // Scenario: northbound rider on lon -1.6, heading toward Northville (centre far north).
  // Three signs of the same town at the same entry edge:
  //   poleA  — right side (east, entry side), lat 48.1015
  //   poleB  — right side (east, entry side), lat 48.10151 (~1m from poleA → same-pole → collapse)
  //   exitLeft — left side (west, exit side), lat 48.1015, same-edge timing as the poles
  //
  // Expected: collapseSamePole(poleA, poleB) → one pole kept (poleA).
  //           dedupeSameEdge({poleA, exitLeft}) → picks poleA (right-side wins).
  //           → exactly ONE scored sprint, signed by poleA.
  const rider: Track = {
    riderId: 'alice', riderName: 'Alice',
    points: [
      { lat: 48.1000, lon: -1.6, time: new Date('2026-06-28T08:00:00Z') },
      { lat: 48.1030, lon: -1.6, time: new Date('2026-06-28T08:00:30Z') },
    ],
  };
  const poleA: Sign = { id: 'poleA', lat: 48.1015, lon: -1.59990, type: 'city', name: 'Northville', source: 'osm' };
  const poleB: Sign = { id: 'poleB', lat: 48.10151, lon: -1.59990, type: 'city', name: 'Northville', source: 'osm' }; // ~1m from poleA
  const exitLeft: Sign = { id: 'exitLeft', lat: 48.1015, lon: -1.60010, type: 'city', name: 'Northville', source: 'osm' };
  const intPlaces: Place[] = [{ name: 'Northville', lat: 48.20, lon: -1.6 }];

  it('yields exactly one scored sprint (the right-side entry) after collapse + dedup', () => {
    const results = computeResults([rider], [poleA, poleB, exitLeft], intPlaces, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const scored = results.filter((r) => r.winnerId !== null);
    // Sanity checks on the geometry
    expect(sideOfRoad(0, { lat: 48.1015, lon: -1.6 }, poleA)).toBe('right');
    expect(sideOfRoad(0, { lat: 48.1015, lon: -1.6 }, exitLeft)).toBe('left');
    // The combined pipeline should produce exactly one scored sprint: the right-side entry pole.
    expect(scored).toHaveLength(1);
    expect(scored[0].sign.id).toBe('poleA');
  });
});

describe('orderByTime', () => {
  it('orders by earliest crossing and pushes no-contest signs last', () => {
    const lateSign: Sign = { id: 'late', lat: 48.1018, lon: -1.6, type: 'region', name: 'Northville', source: 'osm' };
    const offRouteSign: Sign = { id: 'off', lat: 48.9, lon: -1.6, type: 'city', name: 'Far', source: 'osm' };
    const earlySign: Sign = { id: 'early', lat: 48.1005, lon: -1.6, type: 'city', name: 'Northville', source: 'osm' };
    const results = computeResults([alice, bob], [lateSign, earlySign, offRouteSign], places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const ordered = orderByTime(results);
    expect(ordered[0].sign.id).toBe('early');
    expect(ordered[1].sign.id).toBe('late');
    expect(ordered[ordered.length - 1].sign.id).toBe('off'); // no-contest last
  });
});
