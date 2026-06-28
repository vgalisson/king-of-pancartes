import type { BBox, Sign, Track } from './types';
import { fetchSigns } from './overpass';

const METERS_PER_DEG_LAT = 111_320;

export function boundingBox(tracks: Track[], bufferMeters = 200): BBox {
  let south = Infinity, north = -Infinity, west = Infinity, east = -Infinity;
  for (const t of tracks) {
    for (const p of t.points) {
      south = Math.min(south, p.lat);
      north = Math.max(north, p.lat);
      west = Math.min(west, p.lon);
      east = Math.max(east, p.lon);
    }
  }
  if (!Number.isFinite(south)) {
    throw new Error('boundingBox: no track points provided');
  }
  const dLat = bufferMeters / METERS_PER_DEG_LAT;
  const midLat = (south + north) / 2;
  const dLon = bufferMeters / (METERS_PER_DEG_LAT * Math.cos((midLat * Math.PI) / 180));
  return {
    south: south - dLat,
    north: north + dLat,
    west: west - dLon,
    east: east + dLon,
  };
}

export async function getSigns(
  tracks: Track[],
  manualPins: Sign[],
  fetchFn: typeof fetch = fetch,
): Promise<Sign[]> {
  if (tracks.length === 0) return [...manualPins];
  const osm = await fetchSigns(boundingBox(tracks), fetchFn);
  return [...osm, ...manualPins];
}
