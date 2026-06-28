import { describe, it, expect } from 'vitest';
import { normalizeName, townKey, groupSignsByTown, resolveTownCentre } from '../src/towns';
import type { Sign, Place } from '../src/types';

const sign = (id: string, lat: number, lon: number, name?: string): Sign =>
  ({ id, lat, lon, type: 'city', name, source: 'osm' });

describe('normalizeName', () => {
  it('folds case, accents, hyphens, spaces, apostrophes', () => {
    expect(normalizeName('Vern-sur-Seiche')).toBe('vern sur seiche');
    expect(normalizeName('vern sur seiche')).toBe('vern sur seiche');
    expect(normalizeName('Saint-Médard-sur-Ille')).toBe('saint medard sur ille');
    expect(normalizeName("Parc d'Activités")).toBe('parc d activites');
    expect(normalizeName('Parc d’Activités')).toBe('parc d activites');
  });
});

describe('townKey', () => {
  it('keys by normalized name when present', () => {
    expect(townKey(sign('osm/1', 0, 0, 'Rennes'))).toBe('name:rennes');
  });
  it('keys by id when unnamed', () => {
    expect(townKey(sign('osm/2', 0, 0))).toBe('id:osm/2');
  });
});

describe('groupSignsByTown', () => {
  it('groups same-named signs (case/hyphen-insensitive)', () => {
    const g = groupSignsByTown([
      sign('a', 0, 0, 'Montreuil-le-Gast'),
      sign('b', 0, 0, 'Montreuil-Le-Gast'),
      sign('c', 0, 0, 'Rennes'),
    ]);
    expect(g.get('name:montreuil le gast')).toHaveLength(2);
    expect(g.get('name:rennes')).toHaveLength(1);
  });
});

describe('resolveTownCentre', () => {
  const places: Place[] = [{ name: 'Rennes', lat: 48.11, lon: -1.68 }];

  it('uses a matched place node (normalized match)', () => {
    const c = resolveTownCentre([sign('a', 48.0, -1.6, 'rennes')], places);
    expect(c).toEqual({ lat: 48.11, lon: -1.68 });
  });

  it('falls back to centroid when ≥3 signs and no place match', () => {
    const c = resolveTownCentre([
      sign('a', 48.0, -1.6, 'Nowhere'),
      sign('b', 48.2, -1.6, 'Nowhere'),
      sign('c', 48.1, -1.4, 'Nowhere'),
    ], places);
    expect(c!.lat).toBeCloseTo(48.1, 5);
    expect(c!.lon).toBeCloseTo(-1.5333, 3);
  });

  it('returns null with <3 signs and no place match', () => {
    expect(resolveTownCentre([
      sign('a', 48.0, -1.6, 'Nowhere'),
      sign('b', 48.01, -1.6, 'Nowhere'),
    ], places)).toBeNull();
  });
});
