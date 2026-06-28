import type { LatLon, Place, Sign } from './types';

export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/['’_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function townKey(sign: Sign): string {
  return sign.name ? `name:${normalizeName(sign.name)}` : `id:${sign.id}`;
}

export function groupSignsByTown(signs: Sign[]): Map<string, Sign[]> {
  const groups = new Map<string, Sign[]>();
  for (const sign of signs) {
    const key = townKey(sign);
    const list = groups.get(key);
    if (list) list.push(sign);
    else groups.set(key, [sign]);
  }
  return groups;
}

export function resolveTownCentre(townSigns: Sign[], places: Place[]): LatLon | null {
  const named = townSigns.find((s) => s.name)?.name;
  if (named) {
    const key = normalizeName(named);
    const match = places.find((p) => normalizeName(p.name) === key);
    if (match) return { lat: match.lat, lon: match.lon };
  }
  if (townSigns.length >= 3) {
    const lat = townSigns.reduce((sum, s) => sum + s.lat, 0) / townSigns.length;
    const lon = townSigns.reduce((sum, s) => sum + s.lon, 0) / townSigns.length;
    return { lat, lon };
  }
  return null;
}
