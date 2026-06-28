import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildOverpassQuery, parseOverpassResponse, parsePlaces, fetchOsm } from '../src/overpass';

const __dirname = dirname(fileURLToPath(import.meta.url));
const responseJson = JSON.parse(
  readFileSync(join(__dirname, './fixtures/overpass-response.json'), 'utf-8'),
);

const responseWithPlace = {
  elements: [
    ...responseJson.elements,
    { type: 'node', id: 900, lat: 48.11, lon: -1.68, tags: { place: 'city', name: 'Rennes' } },
  ],
};

const bbox = { south: 48.0, west: -1.7, north: 48.4, east: -1.3 };

describe('buildOverpassQuery', () => {
  it('embeds the bbox and unions signs + places', () => {
    const q = buildOverpassQuery(bbox);
    expect(q).toContain('[out:json]');
    expect(q).toContain('48,-1.7,48.4,-1.3');
    expect(q).toContain('traffic_sign');
    expect(q).toContain('"place"');
  });
});

describe('parseOverpassResponse', () => {
  it('maps only traffic_sign nodes to signs (ignores place nodes)', () => {
    const signs = parseOverpassResponse(responseWithPlace);
    expect(signs).toHaveLength(3); // the 3 sign nodes, not the place node
    expect(signs.every((s) => s.id.startsWith('osm/'))).toBe(true);
    expect(signs[0]).toMatchObject({ id: 'osm/111', type: 'city', name: 'Rennes', source: 'osm' });
    expect(signs[0].id).toMatch(/^osm\//);
    expect(typeof signs[0].lat).toBe('number');
    expect(typeof signs[0].lon).toBe('number');
  });

  it('tolerates a sign with no name', () => {
    const signs = parseOverpassResponse(responseJson);
    expect(signs[2].name).toBeUndefined();
  });

  it('returns [] for an empty/odd payload', () => {
    expect(parseOverpassResponse({})).toEqual([]);
    expect(parseOverpassResponse(null)).toEqual([]);
  });

  it('skips elements with a missing or non-numeric id', () => {
    const payload = {
      elements: [
        { type: 'node', id: 111, lat: 48.1015, lon: -1.6001, tags: { traffic_sign: 'city_limit', name: 'Rennes' } },
        { type: 'node', lat: 48.2, lon: -1.5, tags: { traffic_sign: 'city_limit', name: 'No id' } },
        { type: 'node', id: 'abc', lat: 48.3, lon: -1.4, tags: { traffic_sign: 'city_limit', name: 'String id' } },
      ],
    };
    const signs = parseOverpassResponse(payload);
    expect(signs).toHaveLength(1);
    expect(signs[0].id).toBe('osm/111');
  });
});

describe('parsePlaces', () => {
  it('maps place nodes with a name', () => {
    const places = parsePlaces(responseWithPlace);
    expect(places).toEqual([{ name: 'Rennes', lat: 48.11, lon: -1.68 }]);
  });
  it('returns [] for odd payloads', () => {
    expect(parsePlaces(null)).toEqual([]);
    expect(parsePlaces({})).toEqual([]);
  });
});

describe('fetchOsm', () => {
  it('posts the query and returns signs + places', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({ ok: true, json: async () => responseWithPlace } as Response);
    const { signs, places } = await fetchOsm(bbox, fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).toHaveBeenCalledOnce();
    expect(fakeFetch).toHaveBeenCalledWith(
      expect.stringContaining('overpass'),
      expect.objectContaining({ method: 'POST' }),
    );
    expect(signs).toHaveLength(3);
    expect(places).toHaveLength(1);
  });
  it('throws a helpful error on a non-ok response', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({ ok: false, status: 429 } as Response);
    await expect(fetchOsm(bbox, fakeFetch as unknown as typeof fetch)).rejects.toThrow(/Overpass/);
  });
});
