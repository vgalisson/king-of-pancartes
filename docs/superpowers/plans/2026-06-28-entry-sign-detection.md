# Entry-Sign Detection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Score a sign only when a rider is *entering* a town (not leaving), inferred from the rider's direction of travel relative to the town centre.

**Architecture:** Add two pure modules (`direction.ts`, `towns.ts`); extend the OSM fetch to also return `place` nodes (one union Overpass query); extend the crossing detector to return the rider's heading and closest-point; and add a classification stage to the pipeline that collapses same-pole signs, classifies entering vs leaving against the town centre, disambiguates same-edge sign pairs by side of road, and only scores entries. The town centre comes from a fallback chain: matched `place` node → ≥3-sign centroid → low-confidence default.

**Tech Stack:** TypeScript, Vite, Vitest (jsdom), Leaflet. No new dependencies.

## Global Constraints

- Browser-only, in-memory; no new dependencies; GPX in, real OSM signs.
- A sprint counts **only when entering a town**; leaving crossings are discarded.
- The entry sign is the **finish line** — never average two different signs' positions.
- **Collapse only same-pole signs** (same town, ≤ 5 m apart). Do not merge signs that straddle the road.
- A **lone sign is never dropped** by the side-of-road test (GPS noise must not kill a real sprint).
- **Town centre fallback chain:** matched `place` node → sign-centroid only if **≥ 3** signs for that town → otherwise `lowConfidence` default (entry assumed, flagged).
- France drives on the **right**: the entry sign for a rider is on their right.
- Name matching folds case, accents, hyphens, spaces, apostrophes.
- All new logic is pure and unit-tested; full suite green before each commit.

---

### Task 1: `direction.ts` — bearing, entry classification, side of road

**Files:**
- Create: `src/direction.ts`
- Test: `test/direction.test.ts`

**Interfaces:**
- Consumes: `LatLon` from `src/types.ts`.
- Produces:
  - `bearing(a: LatLon, b: LatLon): number` — compass bearing a→b in degrees [0,360).
  - `classifyDirection(headingDeg: number, signPos: LatLon, centre: LatLon, ambiguityCos?: number): 'entering' | 'leaving' | 'ambiguous'` — compares the heading unit vector to the sign→centre direction; `entering` if cos(angle) > ambiguityCos (default 0.17 ≈ within 80°), `leaving` if < −ambiguityCos, else `ambiguous`.
  - `sideOfRoad(headingDeg: number, fromPos: LatLon, signPos: LatLon): 'left' | 'right'` — which side of the rider's heading the sign lies on.

- [ ] **Step 1: Write the failing test `test/direction.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { bearing, classifyDirection, sideOfRoad } from '../src/direction';

describe('bearing', () => {
  it('is ~0° going due north', () => {
    expect(bearing({ lat: 48.0, lon: -1.6 }, { lat: 48.01, lon: -1.6 })).toBeCloseTo(0, 0);
  });
  it('is ~90° going due east', () => {
    expect(bearing({ lat: 48.0, lon: -1.6 }, { lat: 48.0, lon: -1.59 })).toBeCloseTo(90, 0);
  });
  it('is ~180° going due south', () => {
    expect(bearing({ lat: 48.0, lon: -1.6 }, { lat: 47.99, lon: -1.6 })).toBeCloseTo(180, 0);
  });
});

describe('classifyDirection', () => {
  const sign = { lat: 48.0, lon: -1.6 };
  const centreNorth = { lat: 48.05, lon: -1.6 }; // town centre is north of the sign

  it('entering when heading toward the centre', () => {
    expect(classifyDirection(0, sign, centreNorth)).toBe('entering'); // heading north
  });
  it('leaving when heading away from the centre', () => {
    expect(classifyDirection(180, sign, centreNorth)).toBe('leaving'); // heading south
  });
  it('ambiguous when heading roughly perpendicular', () => {
    expect(classifyDirection(90, sign, centreNorth)).toBe('ambiguous'); // heading east
  });
});

describe('sideOfRoad', () => {
  const from = { lat: 48.0, lon: -1.6 };
  it('a sign to the east is on the right when heading north', () => {
    expect(sideOfRoad(0, from, { lat: 48.0, lon: -1.599 })).toBe('right');
  });
  it('a sign to the west is on the left when heading north', () => {
    expect(sideOfRoad(0, from, { lat: 48.0, lon: -1.601 })).toBe('left');
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/direction.test.ts`
Expected: FAIL — cannot resolve `../src/direction`.

- [ ] **Step 3: Implement `src/direction.ts`**

```ts
import type { LatLon } from './types';

const toRad = (deg: number) => (deg * Math.PI) / 180;

export function bearing(a: LatLon, b: LatLon): number {
  const phi1 = toRad(a.lat);
  const phi2 = toRad(b.lat);
  const dLon = toRad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Unit heading vector (east, north) and the sign→target vector in local meters.
function headingVec(headingDeg: number): { x: number; y: number } {
  return { x: Math.sin(toRad(headingDeg)), y: Math.cos(toRad(headingDeg)) };
}
function localVec(from: LatLon, to: LatLon): { x: number; y: number } {
  const latRef = toRad(from.lat);
  return {
    x: toRad(to.lon - from.lon) * Math.cos(latRef), // east
    y: toRad(to.lat - from.lat),                    // north
  };
}

export function classifyDirection(
  headingDeg: number,
  signPos: LatLon,
  centre: LatLon,
  ambiguityCos = 0.17,
): 'entering' | 'leaving' | 'ambiguous' {
  const h = headingVec(headingDeg);
  const c = localVec(signPos, centre);
  const len = Math.hypot(c.x, c.y);
  if (len === 0) return 'ambiguous';
  const cos = (h.x * c.x + h.y * c.y) / len; // h is unit length
  if (cos > ambiguityCos) return 'entering';
  if (cos < -ambiguityCos) return 'leaving';
  return 'ambiguous';
}

export function sideOfRoad(headingDeg: number, fromPos: LatLon, signPos: LatLon): 'left' | 'right' {
  const h = headingVec(headingDeg);
  const d = localVec(fromPos, signPos);
  const crossZ = h.x * d.y - h.y * d.x; // >0 left, <0 right (x=east, y=north)
  return crossZ < 0 ? 'right' : 'left';
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/direction.test.ts`
Expected: PASS — all direction tests.

- [ ] **Step 5: Commit**

```bash
git add src/direction.ts test/direction.test.ts
git commit -m "feat: direction helpers (bearing, entry classification, side of road)"
```

---

### Task 2: `towns.ts` — name normalization, grouping, centre resolution

**Files:**
- Create: `src/towns.ts`
- Modify: `src/types.ts` (add `Place`)
- Test: `test/towns.test.ts`

**Interfaces:**
- Consumes: `LatLon`, `Sign` from `src/types.ts`.
- Produces (in `src/types.ts`): `Place = { name: string; lat: number; lon: number }`.
- Produces (in `src/towns.ts`):
  - `normalizeName(name: string): string` — fold case, accents, hyphens, spaces, apostrophes.
  - `townKey(sign: Sign): string` — `name:<normalized>` when named, else `id:<sign.id>` (unnamed signs are their own town).
  - `groupSignsByTown(signs: Sign[]): Map<string, Sign[]>`.
  - `resolveTownCentre(townSigns: Sign[], places: Place[]): LatLon | null` — matched place → ≥3-sign centroid → null.

- [ ] **Step 1: Add `Place` to `src/types.ts`**

Add after the `Sign` type (around line 20):

```ts
export type Place = { name: string; lat: number; lon: number };
```

- [ ] **Step 2: Write the failing test `test/towns.test.ts`**

```ts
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
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run test/towns.test.ts`
Expected: FAIL — cannot resolve `../src/towns`.

- [ ] **Step 4: Implement `src/towns.ts`**

```ts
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
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run test/towns.test.ts`
Expected: PASS — all towns tests.

- [ ] **Step 6: Commit**

```bash
git add src/towns.ts src/types.ts test/towns.test.ts
git commit -m "feat: town name normalization, grouping, and centre resolution"
```

---

### Task 3: OSM fetch returns signs + places (union query)

**Files:**
- Modify: `src/overpass.ts`
- Modify: `src/signProvider.ts`
- Modify: `src/main.ts:96-104` (getSigns → getOsmData)
- Test: `test/overpass.test.ts`, `test/signProvider.test.ts`

**Interfaces:**
- Consumes: `Place` (Task 2), `BBox`, `Sign`, `Track`.
- Produces:
  - `parsePlaces(json: unknown): Place[]` (in `overpass.ts`).
  - `fetchOsm(bbox: BBox, fetchFn?: typeof fetch): Promise<{ signs: Sign[]; places: Place[] }>` (replaces `fetchSigns`).
  - `getOsmData(tracks: Track[], manualPins: Sign[], fetchFn?: typeof fetch): Promise<{ signs: Sign[]; places: Place[] }>` (replaces `getSigns`).
- `buildOverpassQuery` now unions sign nodes and place nodes.
- `parseOverpassResponse` now only maps nodes that carry a `traffic_sign` tag (so place nodes don't become signs).

- [ ] **Step 1: Update overpass tests `test/overpass.test.ts`**

Replace the fixture-loaded `responseJson` usage so the response includes a place node, and replace the `fetchSigns` describe block with `fetchOsm`. Add these to the file (and update the `import` line):

```ts
import { buildOverpassQuery, parseOverpassResponse, parsePlaces, fetchOsm } from '../src/overpass';
```

Add a place node to the in-test response object used by the fetch test (keep the existing 3 sign nodes from the fixture and append one place node):

```ts
const responseWithPlace = {
  elements: [
    ...responseJson.elements,
    { type: 'node', id: 900, lat: 48.11, lon: -1.68, tags: { place: 'city', name: 'Rennes' } },
  ],
};
```

Update the query test to assert the place clause, and add place-parsing + fetchOsm tests:

```ts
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
    expect(signs).toHaveLength(3);
    expect(places).toHaveLength(1);
  });
  it('throws a helpful error on a non-ok response', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({ ok: false, status: 429 } as Response);
    await expect(fetchOsm(bbox, fakeFetch as unknown as typeof fetch)).rejects.toThrow(/Overpass/);
  });
});
```

Delete the old `describe('fetchSigns', …)` block (replaced by `fetchOsm`). Keep the existing `parseOverpassResponse` "skips elements with a missing or non-numeric id" test.

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/overpass.test.ts`
Expected: FAIL — `parsePlaces`/`fetchOsm` not exported.

- [ ] **Step 3: Update `src/overpass.ts`**

Replace `buildOverpassQuery`, add the `traffic_sign` filter in `parseOverpassResponse`, add `parsePlaces`, and replace `fetchSigns` with `fetchOsm`:

```ts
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
```

- [ ] **Step 4: Update `src/signProvider.ts`**

Replace the import and `getSigns` with `getOsmData` (keep `boundingBox` unchanged):

```ts
import type { BBox, Place, Sign, Track } from './types';
import { fetchOsm } from './overpass';
```

```ts
export async function getOsmData(
  tracks: Track[],
  manualPins: Sign[],
  fetchFn: typeof fetch = fetch,
): Promise<{ signs: Sign[]; places: Place[] }> {
  if (tracks.length === 0) return { signs: [...manualPins], places: [] };
  const { signs, places } = await fetchOsm(boundingBox(tracks), fetchFn);
  return { signs: [...signs, ...manualPins], places };
}
```

- [ ] **Step 5: Update `test/signProvider.test.ts`**

Change the import to `getOsmData`, and update the two `getSigns` tests to destructure `{ signs }` (and the fake-fetch payload may include a place node, but it's optional). Replace the `getSigns` describe block:

```ts
import { boundingBox, getOsmData } from '../src/signProvider';
```

```ts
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
```

(Keep the existing `boundingBox` describe block unchanged.)

- [ ] **Step 6: Update `src/main.ts`** (call site only)

Change the import on line 4 and the fetch call in the upload handler. Replace:

```ts
import { getSigns } from './signProvider';
```
with
```ts
import { getOsmData } from './signProvider';
```

And replace the line `signs = await getSigns(tracks, []);` (inside the `try` around line 98) with:

```ts
    signs = (await getOsmData(tracks, [])).signs;
```

(Places are wired into the pipeline in Task 5; for now only signs are consumed.)

- [ ] **Step 7: Run the full suite**

Run: `npm test`
Expected: PASS — all files, including the updated overpass and signProvider tests.

- [ ] **Step 8: Type-check and commit**

Run: `npx tsc --noEmit` → expect clean.

```bash
git add src/overpass.ts src/signProvider.ts src/main.ts test/overpass.test.ts test/signProvider.test.ts
git commit -m "feat: fetch OSM place nodes alongside signs in one union query"
```

---

### Task 4: Crossing detector returns heading and closest point

**Files:**
- Modify: `src/types.ts` (extend `Crossing`)
- Modify: `src/crossing.ts`
- Test: `test/crossing.test.ts`

**Interfaces:**
- Consumes: `bearing` from `src/direction.ts`; `pointToSegment` from `src/geo.ts`.
- Produces: `Crossing` gains `heading: number` (segment bearing at closest approach, degrees) and `at: LatLon` (closest point on the path). `detectCrossing` signature is unchanged but now populates these fields.

- [ ] **Step 1: Extend `Crossing` in `src/types.ts`**

Replace the `Crossing` type with:

```ts
export type Crossing = {
  riderId: string;
  signId: string;
  time: Date;
  distance: number; // meters, min distance to sign
  heading: number;  // degrees, rider bearing at closest approach
  at: LatLon;       // closest point on the rider's path
};
```

- [ ] **Step 2: Add failing assertions to `test/crossing.test.ts`**

Add a new test (the existing tests still pass since the function signature is unchanged):

```ts
import { bearing } from '../src/direction';

it('reports the rider heading and closest point at the crossing', () => {
  const c = detectCrossing(signOnRoute, track, 30)!;
  // track runs due north along lon -1.6
  expect(c.heading).toBeCloseTo(0, 0);
  expect(c.at.lon).toBeCloseTo(-1.6, 4);
  expect(c.at.lat).toBeCloseTo(48.1015, 3);
  // heading equals the bearing of the closest segment
  expect(c.heading).toBeCloseTo(bearing(track.points[1], track.points[2]), 5);
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run test/crossing.test.ts`
Expected: FAIL — `heading`/`at` are `undefined`.

- [ ] **Step 4: Update `src/crossing.ts`**

```ts
import type { Crossing, LatLon, Sign, Track } from './types';
import { pointToSegment } from './geo';
import { bearing } from './direction';

export function detectCrossing(sign: Sign, track: Track, radiusM: number): Crossing | null {
  let bestDistance = Infinity;
  let bestTimeMs = NaN;
  let bestHeading = 0;
  let bestAt: LatLon | null = null;

  for (let i = 0; i < track.points.length - 1; i++) {
    const a = track.points[i];
    const b = track.points[i + 1];
    const { distance, t } = pointToSegment(sign, a, b);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTimeMs = a.time.getTime() + t * (b.time.getTime() - a.time.getTime());
      bestHeading = bearing(a, b);
      bestAt = { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) };
    }
  }

  if (bestDistance > radiusM || Number.isNaN(bestTimeMs) || bestAt === null) return null;

  return {
    riderId: track.riderId,
    signId: sign.id,
    time: new Date(bestTimeMs),
    distance: bestDistance,
    heading: bestHeading,
    at: bestAt,
  };
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run test/crossing.test.ts`
Expected: PASS — including the new heading/closest-point test.

- [ ] **Step 6: Run the full suite + type-check**

Run: `npm test` → expect PASS. Run: `npx tsc --noEmit` → expect clean. (The resolver and pipeline construct `Crossing` only in tests; those test fixtures will need the new fields — if `tsc` flags any test fixture missing `heading`/`at`, add `heading: 0, at: { lat: 0, lon: 0 }` to those literals. Check `test/resolver.test.ts` and `test/pipeline.test.ts` and `test/scorer.test.ts`.)

- [ ] **Step 7: Commit**

```bash
git add src/types.ts src/crossing.ts test/crossing.test.ts test/resolver.test.ts test/pipeline.test.ts
git commit -m "feat: crossing detector reports rider heading and closest point"
```

---

### Task 5: Pipeline — entry classification, same-pole collapse, low-confidence

**Files:**
- Modify: `src/types.ts` (add `lowConfidence` to `SignResult`)
- Modify: `src/resolver.ts` (default `lowConfidence: false`)
- Modify: `src/pipeline.ts`
- Modify: `src/main.ts` (pass `places` to `computeResults`)
- Test: `test/resolver.test.ts`, `test/pipeline.test.ts`

**Interfaces:**
- Consumes: `groupSignsByTown`, `townKey`, `resolveTownCentre` (towns.ts); `classifyDirection` (direction.ts); `haversine` (geo.ts); `detectCrossing`; `resolveSign`.
- Produces:
  - `SignResult` gains `lowConfidence: boolean`.
  - `computeResults(tracks: Track[], signs: Sign[], places: Place[], radiusM: number, opts: ScoringOptions): SignResult[]` — new `places` parameter; collapses same-pole signs, keeps only entering crossings, flags low-confidence.

- [ ] **Step 1: Add `lowConfidence` to `SignResult` in `src/types.ts`**

Add the field to the `SignResult` type:

```ts
export type SignResult = {
  sign: Sign;
  crossings: Crossing[]; // sorted ascending by time
  status: SignResultStatus;
  winnerId: string | null;
  resolvedManually: boolean;
  points: number;
  lowConfidence: boolean; // town centre undetermined → entry assumed, flag for review
};
```

- [ ] **Step 2: Default `lowConfidence` in `src/resolver.ts`**

Add `lowConfidence: false` to every object returned by `resolveSign` (all four return statements). `resolvePhotoFinish` already spreads `...result`, so it preserves the flag — no change needed there. Example for the no-contest branch:

```ts
  if (sorted.length === 0) {
    return { sign, crossings: sorted, status: 'no-contest', winnerId: null, resolvedManually: false, points: 0, lowConfidence: false };
  }
```

Apply the same `lowConfidence: false` addition to the 1-crossing, photo-finish, and decided branches.

- [ ] **Step 3: Update resolver tests `test/resolver.test.ts`**

The existing assertions use `.status`, `.winnerId`, `.points` — still valid. Add one assertion in the no-contest test:

```ts
    expect(r.lowConfidence).toBe(false);
```

- [ ] **Step 4: Write the failing pipeline tests `test/pipeline.test.ts`**

Replace the file's `computeResults` describe block with the entry-aware version (note the new `places` arg and a town centre to the north so northbound = entering). Keep `orderByTime` tests but update the `computeResults` calls they depend on to pass `[]` for places:

```ts
import { describe, it, expect } from 'vitest';
import { computeResults, orderByTime } from '../src/pipeline';
import { DEFAULT_SCORING, DEFAULT_RADIUS_M } from '../src/types';
import type { Track, Sign, Place } from '../src/types';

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

describe('orderByTime', () => {
  it('orders by earliest crossing and pushes no-contest signs last', () => {
    const lateSign: Sign = { id: 'late', lat: 48.1018, lon: -1.6, type: 'region', name: 'Northville', source: 'osm' };
    const offRouteSign: Sign = { id: 'off', lat: 48.9, lon: -1.6, type: 'city', name: 'Far', source: 'osm' };
    const earlySign: Sign = { id: 'early', lat: 48.1005, lon: -1.6, type: 'city', name: 'Northville', source: 'osm' };
    const results = computeResults([alice, bob], [lateSign, earlySign, offRouteSign], places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const ordered = orderByTime(results);
    expect(ordered[ordered.length - 1].sign.id).toBe('off'); // no-contest last
  });
});
```

- [ ] **Step 5: Run to verify it fails**

Run: `npx vitest run test/pipeline.test.ts`
Expected: FAIL — `computeResults` takes 4 args / doesn't filter by direction.

- [ ] **Step 6: Rewrite `src/pipeline.ts`**

```ts
import type { LatLon, Place, ScoringOptions, Sign, SignResult, Track } from './types';
import { detectCrossing } from './crossing';
import { resolveSign } from './resolver';
import { haversine } from './geo';
import { groupSignsByTown, townKey, resolveTownCentre } from './towns';
import { classifyDirection } from './direction';

const SAME_POLE_M = 5;

// Drop signs of the same town that sit within SAME_POLE_M of an already-kept sign
// (back-to-back pole). Keeps the first encountered; never merges positions.
function collapseSamePole(signs: Sign[]): Sign[] {
  const kept: Sign[] = [];
  for (const [, townSigns] of groupSignsByTown(signs)) {
    const keptForTown: Sign[] = [];
    for (const s of townSigns) {
      if (keptForTown.some((k) => haversine(k, s) <= SAME_POLE_M)) continue;
      keptForTown.push(s);
    }
    kept.push(...keptForTown);
  }
  return kept;
}

export function computeResults(
  tracks: Track[],
  signs: Sign[],
  places: Place[],
  radiusM: number,
  opts: ScoringOptions,
): SignResult[] {
  const collapsed = collapseSamePole(signs);
  const centreByTown = new Map<string, LatLon | null>();
  for (const [key, townSigns] of groupSignsByTown(collapsed)) {
    centreByTown.set(key, resolveTownCentre(townSigns, places));
  }

  return collapsed.map((sign) => {
    const centre = centreByTown.get(townKey(sign)) ?? null;
    let ambiguousSeen = false;
    const entries = [];
    for (const track of tracks) {
      const crossing = detectCrossing(sign, track, radiusM);
      if (!crossing) continue;
      if (centre === null) {
        entries.push(crossing); // can't determine direction → assume entry (low-confidence)
        continue;
      }
      const dir = classifyDirection(crossing.heading, sign, centre);
      if (dir === 'leaving') continue;
      if (dir === 'ambiguous') ambiguousSeen = true;
      entries.push(crossing);
    }
    const result = resolveSign(sign, entries, opts);
    return { ...result, lowConfidence: centre === null || ambiguousSeen };
  });
}

function earliestMs(result: SignResult): number {
  return result.crossings.length > 0 ? result.crossings[0].time.getTime() : Infinity;
}

export function orderByTime(results: SignResult[]): SignResult[] {
  return [...results].sort((a, b) => earliestMs(a) - earliestMs(b));
}
```

- [ ] **Step 7: Wire `places` into `src/main.ts`**

Add `Place` to the type import on line 11:

```ts
import type { Place, Sign, SignResult, Track } from './types';
```

Add module state next to `signs` (after line 14):

```ts
let places: Place[] = [];
```

In the upload handler, capture both signs and places. Replace the line from Task 3 (`signs = (await getOsmData(tracks, [])).signs;`) with:

```ts
    const osm = await getOsmData(tracks, []);
    signs = osm.signs;
    places = osm.places;
```

In `recomputeAndRender`, pass `places` to `computeResults`:

```ts
  results = computeResults(tracks, signs, places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
```

In the `catch` of the upload handler (where `signs = []`), also reset `places = []`. And in the all-invalid early-return branch (where `signs = []; results = [];`), add `places = [];`.

- [ ] **Step 8: Run to verify it passes**

Run: `npx vitest run test/pipeline.test.ts test/resolver.test.ts`
Expected: PASS.

- [ ] **Step 9: Full suite + type-check**

Run: `npm test` → PASS. Run: `npx tsc --noEmit` → clean. Run: `npm run build` → bundles.

- [ ] **Step 10: Commit**

```bash
git add src/types.ts src/resolver.ts src/pipeline.ts src/main.ts test/pipeline.test.ts test/resolver.test.ts
git commit -m "feat: score entries only — classify entering vs leaving, collapse same-pole, flag low-confidence"
```

---

### Task 6: Same-edge pair disambiguation (right side wins)

**Files:**
- Modify: `src/pipeline.ts`
- Test: `test/pipeline.test.ts`

**Interfaces:**
- Consumes: `sideOfRoad` from `src/direction.ts`; `Crossing.at`/`heading` (Task 4).
- Produces: within `computeResults`, when a rider has multiple entering-crossings for the same town within `SAME_EDGE_MS`, only the one on the rider's **right** survives (lone signs untouched). No public signature change.

- [ ] **Step 1: Write the failing test (append to `test/pipeline.test.ts`)**

```ts
import { sideOfRoad } from '../src/direction';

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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/pipeline.test.ts`
Expected: FAIL — both `entry` and `exit` get scored (length 2), because both classify as entering.

- [ ] **Step 3: Update `src/pipeline.ts`**

Add the import and a `SAME_EDGE_MS` constant, and replace the body of `computeResults` so that after gathering entering crossings it runs a per-rider/per-town right-side dedup before resolving. Replace the whole `computeResults` function with:

```ts
import { classifyDirection, sideOfRoad } from './direction';
// (extend the existing direction import to include sideOfRoad)

const SAME_EDGE_MS = 15_000;

type Entry = { sign: Sign; crossing: import('./types').Crossing };

export function computeResults(
  tracks: Track[],
  signs: Sign[],
  places: Place[],
  radiusM: number,
  opts: ScoringOptions,
): SignResult[] {
  const collapsed = collapseSamePole(signs);
  const centreByTown = new Map<string, LatLon | null>();
  for (const [key, townSigns] of groupSignsByTown(collapsed)) {
    centreByTown.set(key, resolveTownCentre(townSigns, places));
  }

  // 1. Gather entering crossings (sign + crossing), and remember which town centres were missing/ambiguous.
  const lowConfTowns = new Set<string>();
  const entries: Entry[] = [];
  for (const sign of collapsed) {
    const key = townKey(sign);
    const centre = centreByTown.get(key) ?? null;
    for (const track of tracks) {
      const crossing = detectCrossing(sign, track, radiusM);
      if (!crossing) continue;
      if (centre === null) {
        entries.push({ sign, crossing });
        lowConfTowns.add(key);
        continue;
      }
      const dir = classifyDirection(crossing.heading, sign, centre);
      if (dir === 'leaving') continue;
      if (dir === 'ambiguous') lowConfTowns.add(key);
      entries.push({ sign, crossing });
    }
  }

  // 2. Per rider, per town: collapse same-edge clusters (within SAME_EDGE_MS) to a single
  //    survivor — the right-side (entry) sign. A lone crossing is always kept.
  const survivors = dedupeSameEdge(entries);

  // 3. Bucket survivors by sign and resolve.
  const bySign = new Map<string, Crossing[]>();
  for (const e of survivors) {
    const list = bySign.get(e.sign.id);
    if (list) list.push(e.crossing);
    else bySign.set(e.sign.id, [e.crossing]);
  }
  return collapsed.map((sign) => {
    const result = resolveSign(sign, bySign.get(sign.id) ?? [], opts);
    return { ...result, lowConfidence: lowConfTowns.has(townKey(sign)) };
  });
}

function dedupeSameEdge(entries: Entry[]): Entry[] {
  // group by rider + town
  const groups = new Map<string, Entry[]>();
  for (const e of entries) {
    const key = `${e.crossing.riderId}|${townKey(e.sign)}`;
    const list = groups.get(key);
    if (list) list.push(e);
    else groups.set(key, [e]);
  }

  const survivors: Entry[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => a.crossing.time.getTime() - b.crossing.time.getTime());
    let i = 0;
    while (i < sorted.length) {
      // build a time cluster
      const cluster = [sorted[i]];
      let j = i + 1;
      while (j < sorted.length && sorted[j].crossing.time.getTime() - cluster[0].crossing.time.getTime() <= SAME_EDGE_MS) {
        cluster.push(sorted[j]);
        j++;
      }
      survivors.push(pickEntry(cluster));
      i = j;
    }
  }
  return survivors;
}

// From a same-edge cluster, keep the right-side sign (the entry); if none reads as right,
// keep the closest to the path. A single-element cluster is returned unchanged.
function pickEntry(cluster: Entry[]): Entry {
  if (cluster.length === 1) return cluster[0];
  const right = cluster.filter((e) => sideOfRoad(e.crossing.heading, e.crossing.at, e.sign) === 'right');
  const pool = right.length > 0 ? right : cluster;
  return pool.reduce((best, e) => (e.crossing.distance < best.crossing.distance ? e : best));
}
```

Also add `Crossing` to the type import at the top of the file:

```ts
import type { Crossing, LatLon, Place, ScoringOptions, Sign, SignResult, Track } from './types';
```

(The `import('./types').Crossing` in the `Entry` type can then be simplified to `Crossing`.)

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/pipeline.test.ts`
Expected: PASS — the pair collapses to the `entry` sign; the lone sign survives.

- [ ] **Step 5: Full suite + type-check**

Run: `npm test` → PASS. Run: `npx tsc --noEmit` → clean.

- [ ] **Step 6: Commit**

```bash
git add src/pipeline.ts test/pipeline.test.ts
git commit -m "feat: disambiguate same-edge sign pairs by side of road (entry on the right)"
```

---

### Task 7: UI — low-confidence marker and dismissal

**Files:**
- Modify: `src/ui/panel.ts`
- Modify: `src/main.ts`
- Modify: `src/ui/styles.css`

**Interfaces:**
- Consumes: `SignResult.lowConfidence`.
- Produces: `SidePanel.onDismiss(cb: (signId: string) => void): void`; a ⚠️ marker + "Not an entry" button on low-confidence decided rows in the timeline. `main.ts` handles dismissal by voiding that result (no winner, no points) and re-rendering.

- [ ] **Step 1: Add the dismiss callback and marker to `src/ui/panel.ts`**

Add a `dismissCb` field and `onDismiss` method alongside the existing `selectCb`/`resolveCb` (mirror their pattern):

```ts
  private dismissCb: (signId: string) => void = () => {};

  onDismiss(cb: (signId: string) => void): void {
    this.dismissCb = cb;
  }
```

In `renderTimeline`, in the **decided** branch (the `else` that builds the `🏆 …` text), when `res.lowConfidence` is true, append a marker and a dismiss button. Replace the decided-branch body so it builds nodes instead of only text:

```ts
      } else {
        const winner = res.winnerId ? nameById.get(res.winnerId) ?? res.winnerId : '—';
        const gap = res.crossings.length >= 2
          ? ` · +${formatGap(res.crossings[1].time.getTime() - res.crossings[0].time.getTime())}`
          : '';
        const text = document.createElement('span');
        text.textContent = `🏆 ${winner} · ${res.points} pt${res.points === 1 ? '' : 's'}${gap}` +
          (res.resolvedManually ? ' · (manual)' : '');
        detail.append(text);
        if (res.lowConfidence) {
          const warn = document.createElement('span');
          warn.className = 'kp-lowconf';
          warn.textContent = ' ⚠️ entry uncertain';
          const dismiss = document.createElement('button');
          dismiss.className = 'kp-dismiss';
          dismiss.textContent = 'Not an entry';
          dismiss.onclick = () => this.dismissCb(res.sign.id);
          detail.append(warn, dismiss);
        }
      }
```

- [ ] **Step 2: Handle dismissal in `src/main.ts`**

After the `panel.onResolve(...)` block, add:

```ts
panel.onDismiss((signId) => {
  results = results.map((r) =>
    r.sign.id === signId
      ? { ...r, status: 'no-contest', winnerId: null, points: 0, lowConfidence: false }
      : r,
  );
  raceMap.render(tracks, results);
  renderPanel();
});
```

- [ ] **Step 3: Style the marker in `src/ui/styles.css`**

Append:

```css
.kp-lowconf { color: #b8860b; font-size: 12px; }
.kp-dismiss { margin-left: 6px; font-size: 12px; padding: 1px 6px; cursor: pointer; }
```

- [ ] **Step 4: Verify build + suite + types**

Run: `npm test` → PASS (no test changes; UI verified manually). Run: `npx tsc --noEmit` → clean. Run: `npm run build` → bundles cleanly.

- [ ] **Step 5: Manual verification**

Run: `npm run dev`. In the browser:
1. Upload two real GPX files from a ride through towns.
2. Confirm signs you *entered* appear with a winner; signs only *left* do not appear as sprints.
3. If any sprint shows "⚠️ entry uncertain", confirm a "Not an entry" button voids it (winner/points removed, leaderboard updates) and the map re-colors that marker.
4. No console errors.

- [ ] **Step 6: Commit**

```bash
git add src/ui/panel.ts src/main.ts src/ui/styles.css
git commit -m "feat: flag low-confidence entries with a dismiss control"
```

---

## Self-Review

**Spec coverage:**
- Infer entry vs exit from direction → Task 1 (`classifyDirection`), Task 5 (applied). ✔
- Town centre = matched place node → ≥3-sign centroid → low-confidence → Task 2 (`resolveTownCentre`), Task 3 (fetch places), Task 5 (applied + flag). ✔
- One union Overpass query for signs + places → Task 3. ✔
- Name normalization (case/accents/hyphens/spaces/apostrophes) → Task 2. ✔
- Heading + closest point from the detector → Task 4. ✔
- Collapse same-pole (≤5m, same town) → Task 5 (`collapseSamePole`). ✔
- Same-edge pair: keep right-side, never drop a lone sign → Task 6. ✔
- Only entries scored; pure-exit signs no-contest/hidden → Task 5/6. ✔
- `Crossing.heading`/`at`, `SignResult.lowConfidence`, `Place` types → Tasks 2/4/5. ✔
- UI ⚠️ marker + dismiss → Task 7. ✔
- Testing of every pure unit → Tasks 1–6. ✔

**Placeholder scan:** No TBD/TODO; every code step has complete, directly-usable code.

**Type consistency:** `Place`, `Crossing.heading`, `Crossing.at`, `SignResult.lowConfidence` are introduced once and consumed consistently. Function names match across tasks: `bearing`, `classifyDirection`, `sideOfRoad`, `normalizeName`, `townKey`, `groupSignsByTown`, `resolveTownCentre`, `parsePlaces`, `fetchOsm`, `getOsmData`, `collapseSamePole`, `computeResults` (new `places` arg), `dedupeSameEdge`, `pickEntry`. `computeResults`' signature changes in Task 5 and all call sites (main.ts, pipeline tests) are updated in the same task.
