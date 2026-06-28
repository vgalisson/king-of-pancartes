import type { BBox, Place, Sign } from './types';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

// Union: city-limit signs + settlement place nodes (used to find the town centre).
export function buildOverpassQuery(bbox: BBox): string {
  const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  return `[out:json][timeout:25];
(
  node["traffic_sign"~"city_limit|FR:EB10|FR:E31"](${b});
  node["place"~"city|town|village|hamlet|locality"](${b});
);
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
    if (!el.tags?.traffic_sign) continue; // ignore place nodes
    signs.push({ id: `osm/${el.id}`, lat: el.lat, lon: el.lon, type: 'city', name: el.tags?.name, source: 'osm' });
  }
  return signs;
}

export function parsePlaces(json: unknown): Place[] {
  const elements = (json as { elements?: unknown })?.elements;
  if (!Array.isArray(elements)) return [];
  const places: Place[] = [];
  for (const el of elements as OverpassElement[]) {
    if (el.type !== 'node' || typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
    if (!el.tags?.place || !el.tags?.name) continue;
    places.push({ name: el.tags.name, lat: el.lat, lon: el.lon });
  }
  return places;
}

export async function fetchOsm(
  bbox: BBox,
  fetchFn: typeof fetch = fetch,
): Promise<{ signs: Sign[]; places: Place[] }> {
  const res = await fetchFn(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(buildOverpassQuery(bbox)),
  });
  if (!res.ok) {
    throw new Error(`Overpass request failed (HTTP ${res.status}). It may be rate-limited; try again.`);
  }
  const json = await res.json();
  return { signs: parseOverpassResponse(json), places: parsePlaces(json) };
}
