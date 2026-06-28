import { describe, it, expect, vi } from 'vitest';
import { boundingBox, getOsmData } from '../src/signProvider';
import type { Track, Sign } from '../src/types';

const track: Track = {
  riderId: 'r1', riderName: 'Alice',
  points: [
    { lat: 48.10, lon: -1.60, time: new Date('2026-06-28T08:00:00Z') },
    { lat: 48.20, lon: -1.50, time: new Date('2026-06-28T08:10:00Z') },
  ],
};

describe('boundingBox', () => {
  it('spans all points and is buffered outward', () => {
    const b = boundingBox([track], 200);
    expect(b.south).toBeLessThan(48.10);
    expect(b.north).toBeGreaterThan(48.20);
    expect(b.west).toBeLessThan(-1.60);
    expect(b.east).toBeGreaterThan(-1.50);
  });

  it('throws when given a track with no points', () => {
    expect(() => boundingBox([{ riderId: 'r', riderName: 'R', points: [] }])).toThrow('no track points');
  });
});

describe('getOsmData', () => {
  it('merges OSM signs with manual pins and returns places', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        elements: [
          { type: 'node', id: 1, lat: 48.15, lon: -1.55, tags: { traffic_sign: 'city_limit', name: 'Town' } },
          { type: 'node', id: 2, lat: 48.16, lon: -1.54, tags: { place: 'village', name: 'Town' } },
        ],
      }),
    } as Response);
    const manual: Sign = { id: 'manual/a', lat: 48.18, lon: -1.52, type: 'departement', source: 'manual' };
    const { signs, places } = await getOsmData([track], [manual], fakeFetch as unknown as typeof fetch);
    expect(signs.map((s) => s.id)).toContain('osm/1');
    expect(signs.map((s) => s.id)).toContain('manual/a');
    expect(places).toHaveLength(1);
  });

  it('skips the network when there are no tracks', async () => {
    const fakeFetch = vi.fn();
    const manual: Sign = { id: 'manual/a', lat: 48.18, lon: -1.52, type: 'city', source: 'manual' };
    const { signs, places } = await getOsmData([], [manual], fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(signs).toEqual([manual]);
    expect(places).toEqual([]);
  });
});
