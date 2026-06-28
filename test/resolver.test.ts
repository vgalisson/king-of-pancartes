import { describe, it, expect } from 'vitest';
import { resolveSign, resolvePhotoFinish } from '../src/resolver';
import { DEFAULT_SCORING } from '../src/types';
import type { Sign, Crossing } from '../src/types';

const sign: Sign = { id: 's1', lat: 48.1, lon: -1.6, type: 'departement', source: 'osm' };
const cross = (riderId: string, iso: string): Crossing =>
  ({ riderId, signId: 's1', time: new Date(iso), distance: 5, heading: 0, at: { lat: 0, lon: 0 } });

describe('resolveSign', () => {
  it('no-contest when nobody passed', () => {
    const r = resolveSign(sign, [], DEFAULT_SCORING);
    expect(r.status).toBe('no-contest');
    expect(r.winnerId).toBeNull();
    expect(r.points).toBe(0);
    expect(r.lowConfidence).toBe(false);
  });

  it('a lone finisher is decided and wins the tier points', () => {
    const r = resolveSign(sign, [cross('alice', '2026-06-28T08:00:00Z')], DEFAULT_SCORING);
    expect(r.status).toBe('decided');
    expect(r.winnerId).toBe('alice');
    expect(r.points).toBe(3); // departement
    expect(r.lowConfidence).toBe(false);
  });

  it('a clear gap (>= 1s) is decided for the earliest rider', () => {
    const r = resolveSign(sign, [
      cross('bob', '2026-06-28T08:00:05Z'),
      cross('alice', '2026-06-28T08:00:02Z'),
    ], DEFAULT_SCORING);
    expect(r.status).toBe('decided');
    expect(r.winnerId).toBe('alice');
    expect(r.crossings[0].riderId).toBe('alice'); // sorted ascending
    expect(r.points).toBe(3);
    expect(r.lowConfidence).toBe(false);
  });

  it('a sub-second gap is a photo-finish with no winner and no points', () => {
    const r = resolveSign(sign, [
      cross('alice', '2026-06-28T08:00:02.000Z'),
      cross('bob', '2026-06-28T08:00:02.400Z'),
    ], DEFAULT_SCORING);
    expect(r.status).toBe('photo-finish');
    expect(r.winnerId).toBeNull();
    expect(r.points).toBe(0);
    expect(r.lowConfidence).toBe(false);
  });
});

describe('resolvePhotoFinish', () => {
  it('manually awards a photo finish to the chosen rider', () => {
    const pf = resolveSign(sign, [
      cross('alice', '2026-06-28T08:00:02.000Z'),
      cross('bob', '2026-06-28T08:00:02.400Z'),
    ], DEFAULT_SCORING);
    const decided = resolvePhotoFinish(pf, 'bob', DEFAULT_SCORING);
    expect(decided.status).toBe('decided');
    expect(decided.winnerId).toBe('bob');
    expect(decided.resolvedManually).toBe(true);
    expect(decided.points).toBe(3);
  });
});
