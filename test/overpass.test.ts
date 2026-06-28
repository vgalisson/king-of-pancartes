import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildOverpassQuery, parseOverpassResponse, fetchSigns } from '../src/overpass';

const __dirname = dirname(fileURLToPath(import.meta.url));
const responseJson = JSON.parse(
  readFileSync(join(__dirname, './fixtures/overpass-response.json'), 'utf-8'),
);

const bbox = { south: 48.0, west: -1.7, north: 48.4, east: -1.3 };

describe('buildOverpassQuery', () => {
  it('embeds the bbox and asks for JSON', () => {
    const q = buildOverpassQuery(bbox);
    expect(q).toContain('[out:json]');
    expect(q).toContain('48,-1.7,48.4,-1.3'); // bbox order S,W,N,E
    expect(q).toContain('traffic_sign');
  });
});

describe('parseOverpassResponse', () => {
  it('maps nodes to OSM city signs', () => {
    const signs = parseOverpassResponse(responseJson);
    expect(signs).toHaveLength(3);
    expect(signs[0]).toMatchObject({
      id: 'osm/111', lat: 48.1015, lon: -1.6001, type: 'city', name: 'Rennes', source: 'osm',
    });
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
        { type: 'node', id: 111, lat: 48.1015, lon: -1.6001, tags: { name: 'Rennes' } },
        { type: 'node', lat: 48.2, lon: -1.5, tags: { name: 'No id' } },
        { type: 'node', id: 'abc', lat: 48.3, lon: -1.4, tags: { name: 'String id' } },
      ],
    };
    const signs = parseOverpassResponse(payload);
    expect(signs).toHaveLength(1);
    expect(signs[0].id).toBe('osm/111');
  });
});

describe('fetchSigns', () => {
  it('posts the query and parses the response', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => responseJson,
    } as Response);

    const signs = await fetchSigns(bbox, fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).toHaveBeenCalledOnce();
    expect(fakeFetch).toHaveBeenCalledWith(
      expect.stringContaining('overpass'),
      expect.objectContaining({ method: 'POST' }),
    );
    expect(signs).toHaveLength(3);
  });

  it('throws a helpful error on a non-ok response', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({ ok: false, status: 429 } as Response);
    await expect(fetchSigns(bbox, fakeFetch as unknown as typeof fetch)).rejects.toThrow(/Overpass/);
  });
});
