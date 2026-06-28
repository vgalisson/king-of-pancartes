import type { BBox, Sign } from './types';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

// City-entry signs: generic `city_limit` plus the French entrée-d'agglomération codes.
export function buildOverpassQuery(bbox: BBox): string {
  const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  return `[out:json][timeout:25];
node["traffic_sign"~"city_limit|FR:EB10|FR:E31"](${b});
out;`;
}

type OverpassElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
};

export function parseOverpassResponse(json: unknown): Sign[] {
  const elements = (json as { elements?: unknown })?.elements;
  if (!Array.isArray(elements)) return [];
  const signs: Sign[] = [];
  for (const el of elements as OverpassElement[]) {
    if (el.type !== 'node' || typeof el.id !== 'number' || typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
    signs.push({
      id: `osm/${el.id}`,
      lat: el.lat,
      lon: el.lon,
      type: 'city',
      name: el.tags?.name,
      source: 'osm',
    });
  }
  return signs;
}

export async function fetchSigns(bbox: BBox, fetchFn: typeof fetch = fetch): Promise<Sign[]> {
  const res = await fetchFn(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(buildOverpassQuery(bbox)),
  });
  if (!res.ok) {
    throw new Error(`Overpass request failed (HTTP ${res.status}). It may be rate-limited; try again.`);
  }
  return parseOverpassResponse(await res.json());
}
