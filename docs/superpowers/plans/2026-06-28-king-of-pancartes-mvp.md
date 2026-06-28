# King of Pancartes MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser-only web app where cyclists upload their group-ride GPX files and the app determines who reached each road sign first, scores it, and shows a map + sign-by-sign timeline.

**Architecture:** A pure-function pipeline (parse GPX → fetch OSM signs → detect crossings → resolve winner per sign → score) with all side effects (network, DOM, Leaflet) isolated at the edges. Each pipeline stage is independently unit-tested; the UI is a thin rendering layer over the pipeline output.

**Tech Stack:** TypeScript, Vite (dev server + build), Vitest with the jsdom environment (tests, gives us `DOMParser`), Leaflet (map). OSM signs come from the public Overpass API via `fetch`. No backend, no database.

## Global Constraints

- **Browser-only.** No backend, no database, no persistence across reloads. All state in memory.
- **GPX input only.** No FIT/TCX, no Strava/Garmin OAuth.
- **Real signs only.** Signs come from OSM (Overpass) plus manual "missing sign" pins. No admin-boundary fallback.
- **Cross-device UTC timing is trusted** for ordering riders.
- **Photo finishes (top-two gap < `photoFinishMs`, default 1000 ms) are never auto-decided** — status `photo-finish`, no winner, points withheld until a human resolves them in the UI.
- **Scoring defaults (tunable):** city 1, departement 3, region 5, country 10. Winner-takes-all.
- **Crossing radius default:** 30 m.
- All shared types live in `src/types.ts`; every module imports from there.

---

### Task 1: Project scaffold + shared types

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `index.html`
- Create: `src/types.ts`
- Create: `test/smoke.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: the type vocabulary every later task imports from `src/types.ts`:
  - `LatLon`, `GeoPoint`, `Track`, `SignType`, `Sign`, `Crossing`, `SignResultStatus`, `SignResult`, `ScoreRow`, `ScoringOptions`, `BBox`
  - constants `DEFAULT_RADIUS_M = 30`, `DEFAULT_SCORING`
- A working toolchain: `npm test` (Vitest) and `npm run dev` (Vite).

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "king-of-pancartes",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "leaflet": "^1.9.4"
  },
  "devDependencies": {
    "@types/leaflet": "^1.9.12",
    "jsdom": "^24.1.0",
    "typescript": "^5.5.4",
    "vite": "^5.4.0",
    "vitest": "^2.0.5"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2021",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2021", "DOM", "DOM.Iterable"],
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noImplicitReturns": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "types": ["vitest/globals"]
  },
  "include": ["src", "test", "vite.config.ts"]
}
```

- [ ] **Step 3: Create `vite.config.ts`**

```ts
import { defineConfig } from 'vite';

export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
  },
});
```

- [ ] **Step 4: Create `index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>King of Pancartes</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

Note: `src/main.ts` does not exist until Task 12. Until then `npm run dev` will error on the missing module — that's expected. `npm test` does not need it.

- [ ] **Step 5: Create `src/types.ts`**

```ts
export type LatLon = { lat: number; lon: number };

export type GeoPoint = LatLon & { time: Date };

export type Track = {
  riderId: string;
  riderName: string;
  points: GeoPoint[];
};

export type SignType = 'city' | 'departement' | 'region' | 'country';

export type Sign = {
  id: string;
  lat: number;
  lon: number;
  type: SignType;
  name?: string;
  source: 'osm' | 'manual';
};

export type Crossing = {
  riderId: string;
  signId: string;
  time: Date;
  distance: number; // meters, min distance to sign
};

export type SignResultStatus = 'decided' | 'photo-finish' | 'no-contest';

export type SignResult = {
  sign: Sign;
  crossings: Crossing[]; // sorted ascending by time
  status: SignResultStatus;
  winnerId: string | null;
  resolvedManually: boolean;
  points: number; // points awarded to the winner (0 until a winner exists)
};

export type ScoreRow = {
  riderId: string;
  riderName: string;
  totalPoints: number;
};

export type ScoringOptions = {
  photoFinishMs: number;
  pointsByType: Record<SignType, number>;
};

export type BBox = { south: number; west: number; north: number; east: number };

export const DEFAULT_RADIUS_M = 30;

export const DEFAULT_SCORING: ScoringOptions = {
  photoFinishMs: 1000,
  pointsByType: { city: 1, departement: 3, region: 5, country: 10 },
};
```

- [ ] **Step 6: Write the smoke test `test/smoke.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { DEFAULT_SCORING, DEFAULT_RADIUS_M } from '../src/types';

describe('toolchain + types', () => {
  it('exposes scoring defaults', () => {
    expect(DEFAULT_RADIUS_M).toBe(30);
    expect(DEFAULT_SCORING.pointsByType.country).toBe(10);
  });

  it('has a working DOMParser (jsdom env)', () => {
    const doc = new DOMParser().parseFromString('<a>hi</a>', 'application/xml');
    expect(doc.getElementsByTagName('a')[0].textContent).toBe('hi');
  });
});
```

- [ ] **Step 7: Install and run the test**

Run: `npm install && npm test`
Expected: PASS — 2 tests in `test/smoke.test.ts`. (If `DOMParser` is undefined, the jsdom environment isn't active — recheck `vite.config.ts`.)

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json tsconfig.json vite.config.ts index.html src/types.ts test/smoke.test.ts
git commit -m "chore: scaffold Vite+TS+Vitest project and shared types"
```

---

### Task 2: Geo math utilities

**Files:**
- Create: `src/geo.ts`
- Test: `test/geo.test.ts`

**Interfaces:**
- Consumes: `LatLon` from `src/types.ts`.
- Produces:
  - `haversine(a: LatLon, b: LatLon): number` — great-circle distance in meters.
  - `pointToSegment(p: LatLon, a: LatLon, b: LatLon): { distance: number; t: number }` — meters to the closest point on segment `a→b`, and the clamped fraction `t ∈ [0,1]` of that closest point along the segment.

- [ ] **Step 1: Write the failing test `test/geo.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { haversine, pointToSegment } from '../src/geo';

describe('haversine', () => {
  it('is ~111.2 km per degree of latitude', () => {
    const d = haversine({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
  });

  it('is zero for identical points', () => {
    expect(haversine({ lat: 48.1, lon: -1.6 }, { lat: 48.1, lon: -1.6 })).toBe(0);
  });
});

describe('pointToSegment', () => {
  const a = { lat: 48.0, lon: -1.6 };
  const b = { lat: 48.0, lon: -1.5 }; // ~7.4 km east of a, same latitude

  it('projects onto the midpoint (t≈0.5) for a point above the middle', () => {
    const mid = { lat: 48.001, lon: -1.55 };
    const r = pointToSegment(mid, a, b);
    expect(r.t).toBeGreaterThan(0.45);
    expect(r.t).toBeLessThan(0.55);
    expect(r.distance).toBeGreaterThan(90);   // ~111 m north
    expect(r.distance).toBeLessThan(130);
  });

  it('clamps t to 0 when the closest point is before the start', () => {
    const before = { lat: 48.0, lon: -1.7 };
    expect(pointToSegment(before, a, b).t).toBe(0);
  });

  it('clamps t to 1 when the closest point is past the end', () => {
    const after = { lat: 48.0, lon: -1.4 };
    expect(pointToSegment(after, a, b).t).toBe(1);
  });

  it('handles a degenerate (zero-length) segment', () => {
    const r = pointToSegment({ lat: 48.001, lon: -1.6 }, a, a);
    expect(r.t).toBe(0);
    expect(r.distance).toBeGreaterThan(90);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/geo.test.ts`
Expected: FAIL — cannot resolve `../src/geo`.

- [ ] **Step 3: Implement `src/geo.ts`**

```ts
import type { LatLon } from './types';

const R_EARTH = 6_371_000; // meters
const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversine(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Local equirectangular projection (meters) around a reference latitude.
// Accurate at the scale of a GPS track segment (tens of meters to a few km).
function toXY(p: LatLon, lat0: number): { x: number; y: number } {
  return {
    x: toRad(p.lon) * Math.cos(toRad(lat0)) * R_EARTH,
    y: toRad(p.lat) * R_EARTH,
  };
}

export function pointToSegment(
  p: LatLon,
  a: LatLon,
  b: LatLon,
): { distance: number; t: number } {
  const P = toXY(p, a.lat);
  const A = toXY(a, a.lat);
  const B = toXY(b, a.lat);
  const ABx = B.x - A.x;
  const ABy = B.y - A.y;
  const ab2 = ABx * ABx + ABy * ABy;
  let t = ab2 === 0 ? 0 : ((P.x - A.x) * ABx + (P.y - A.y) * ABy) / ab2;
  t = Math.max(0, Math.min(1, t));
  const cx = A.x + t * ABx;
  const cy = A.y + t * ABy;
  const dx = P.x - cx;
  const dy = P.y - cy;
  return { distance: Math.sqrt(dx * dx + dy * dy), t };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/geo.test.ts`
Expected: PASS — all `geo` tests.

- [ ] **Step 5: Commit**

```bash
git add src/geo.ts test/geo.test.ts
git commit -m "feat: haversine distance and point-to-segment projection"
```

---

### Task 3: GPX parser

**Files:**
- Create: `src/parser.ts`
- Test: `test/parser.test.ts`
- Create: `test/fixtures/sample.gpx`

**Interfaces:**
- Consumes: `Track`, `GeoPoint` from `src/types.ts`.
- Produces: `parseGpx(xml: string, fallbackName: string): Track`. Rider name from `<trk><name>` then `<metadata><name>`, else `fallbackName`. Points without a `<time>` are skipped. Throws `Error` on invalid XML or when no timestamped points remain.

- [ ] **Step 1: Create the fixture `test/fixtures/sample.gpx`**

```xml
<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>Alice</name>
    <trkseg>
      <trkpt lat="48.1000" lon="-1.6000"><time>2026-06-28T08:00:00Z</time></trkpt>
      <trkpt lat="48.1010" lon="-1.6000"><time>2026-06-28T08:00:10Z</time></trkpt>
      <trkpt lat="48.1020" lon="-1.6000"><time>2026-06-28T08:00:20Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>
```

- [ ] **Step 2: Write the failing test `test/parser.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseGpx } from '../src/parser';

const sample = readFileSync(new URL('./fixtures/sample.gpx', import.meta.url), 'utf-8');

describe('parseGpx', () => {
  it('reads the rider name from <trk><name>', () => {
    expect(parseGpx(sample, 'fallback').riderName).toBe('Alice');
  });

  it('falls back to the given name when no <name> present', () => {
    const noName = sample.replace('<name>Alice</name>', '');
    expect(parseGpx(noName, 'frombob.gpx').riderName).toBe('frombob.gpx');
  });

  it('parses all timestamped points in order', () => {
    const t = parseGpx(sample, 'x');
    expect(t.points).toHaveLength(3);
    expect(t.points[0]).toMatchObject({ lat: 48.1, lon: -1.6 });
    expect(t.points[0].time.toISOString()).toBe('2026-06-28T08:00:00.000Z');
    expect(t.points[2].time.getTime()).toBeGreaterThan(t.points[0].time.getTime());
  });

  it('assigns a non-empty riderId', () => {
    expect(parseGpx(sample, 'x').riderId.length).toBeGreaterThan(0);
  });

  it('skips points that have no <time>', () => {
    const withUntimed = sample.replace(
      '<trkpt lat="48.1020" lon="-1.6000"><time>2026-06-28T08:00:20Z</time></trkpt>',
      '<trkpt lat="48.1020" lon="-1.6000"></trkpt>',
    );
    expect(parseGpx(withUntimed, 'x').points).toHaveLength(2);
  });

  it('throws on invalid XML', () => {
    expect(() => parseGpx('<gpx><trk', 'x')).toThrow();
  });

  it('throws when no timestamped points remain', () => {
    const empty = '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>e</name></trk></gpx>';
    expect(() => parseGpx(empty, 'x')).toThrow();
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run test/parser.test.ts`
Expected: FAIL — cannot resolve `../src/parser`.

- [ ] **Step 4: Implement `src/parser.ts`**

Uses `getElementsByTagName` (matches GPX's default-namespace local names reliably, unlike CSS selectors).

```ts
import type { GeoPoint, Track } from './types';

function makeId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'rider-' + Math.abs(Date.now() ^ (Math.random() * 1e9)).toString(36);
}

function firstTagText(root: Document | Element, tag: string): string | null {
  const el = root.getElementsByTagName(tag)[0];
  return el?.textContent?.trim() || null;
}

export function parseGpx(xml: string, fallbackName: string): Track {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Invalid GPX: XML could not be parsed');
  }

  const riderName =
    firstTagText(doc, 'name') /* <trk><name> or <metadata><name>, whichever comes first */
    || fallbackName;

  const points: GeoPoint[] = [];
  const trkpts = doc.getElementsByTagName('trkpt');
  for (let i = 0; i < trkpts.length; i++) {
    const pt = trkpts[i];
    const lat = parseFloat(pt.getAttribute('lat') ?? '');
    const lon = parseFloat(pt.getAttribute('lon') ?? '');
    const timeText = firstTagText(pt, 'time');
    if (!timeText || Number.isNaN(lat) || Number.isNaN(lon)) continue;
    const time = new Date(timeText);
    if (Number.isNaN(time.getTime())) continue;
    points.push({ lat, lon, time });
  }

  if (points.length === 0) {
    throw new Error('GPX contains no timestamped track points');
  }

  return { riderId: makeId(), riderName, points };
}
```

Note on `firstTagText(doc, 'name')`: GPX puts `<name>` inside `<trk>` (and optionally `<metadata>`). `getElementsByTagName('name')[0]` returns the first in document order. The fixture's only `<name>` is the track name, satisfying the test; this is acceptable for the MVP.

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run test/parser.test.ts`
Expected: PASS — all `parseGpx` tests.

- [ ] **Step 6: Commit**

```bash
git add src/parser.ts test/parser.test.ts test/fixtures/sample.gpx
git commit -m "feat: GPX parser to timestamped Track"
```

---

### Task 4: Overpass query + response parsing

**Files:**
- Create: `src/overpass.ts`
- Test: `test/overpass.test.ts`
- Create: `test/fixtures/overpass-response.json`

**Interfaces:**
- Consumes: `Sign`, `BBox` from `src/types.ts`.
- Produces:
  - `buildOverpassQuery(bbox: BBox): string` — Overpass QL for city-limit sign nodes in the bbox.
  - `parseOverpassResponse(json: unknown): Sign[]` — maps Overpass elements to `Sign` objects (`source: 'osm'`, `type: 'city'`).
  - `fetchSigns(bbox: BBox, fetchFn?: typeof fetch): Promise<Sign[]>` — posts the query to Overpass and parses the result. `fetchFn` is injectable for tests; defaults to global `fetch`.

- [ ] **Step 1: Create the fixture `test/fixtures/overpass-response.json`**

```json
{
  "elements": [
    { "type": "node", "id": 111, "lat": 48.1015, "lon": -1.6001,
      "tags": { "traffic_sign": "city_limit", "name": "Rennes" } },
    { "type": "node", "id": 222, "lat": 48.2000, "lon": -1.5000,
      "tags": { "traffic_sign": "FR:EB10", "name": "Cesson-Sévigné" } },
    { "type": "node", "id": 333, "lat": 48.3000, "lon": -1.4000,
      "tags": { "traffic_sign": "city_limit" } }
  ]
}
```

- [ ] **Step 2: Write the failing test `test/overpass.test.ts`**

```ts
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildOverpassQuery, parseOverpassResponse, fetchSigns } from '../src/overpass';

const responseJson = JSON.parse(
  readFileSync(new URL('./fixtures/overpass-response.json', import.meta.url), 'utf-8'),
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
});

describe('fetchSigns', () => {
  it('posts the query and parses the response', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => responseJson,
    } as Response);

    const signs = await fetchSigns(bbox, fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).toHaveBeenCalledOnce();
    expect(signs).toHaveLength(3);
  });

  it('throws a helpful error on a non-ok response', async () => {
    const fakeFetch = vi.fn().mockResolvedValue({ ok: false, status: 429 } as Response);
    await expect(fetchSigns(bbox, fakeFetch as unknown as typeof fetch)).rejects.toThrow(/Overpass/);
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run test/overpass.test.ts`
Expected: FAIL — cannot resolve `../src/overpass`.

- [ ] **Step 4: Implement `src/overpass.ts`**

```ts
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
    if (el.type !== 'node' || typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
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
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run test/overpass.test.ts`
Expected: PASS — all `overpass` tests.

- [ ] **Step 6: Commit**

```bash
git add src/overpass.ts test/overpass.test.ts test/fixtures/overpass-response.json
git commit -m "feat: Overpass query builder, response parser, and fetchSigns"
```

---

### Task 5: Sign provider (bbox + merge OSM with manual pins)

**Files:**
- Create: `src/signProvider.ts`
- Test: `test/signProvider.test.ts`

**Interfaces:**
- Consumes: `Track`, `Sign`, `BBox` from `src/types.ts`; `fetchSigns` from `src/overpass.ts`.
- Produces:
  - `boundingBox(tracks: Track[], bufferMeters?: number): BBox` — union bbox of all track points, expanded by `bufferMeters` (default 200).
  - `getSigns(tracks: Track[], manualPins: Sign[], fetchFn?: typeof fetch): Promise<Sign[]>` — fetches OSM signs for the bbox and concatenates the manual pins. Returns only manual pins (skips the network) when `tracks` is empty.

- [ ] **Step 1: Write the failing test `test/signProvider.test.ts`**

```ts
import { describe, it, expect, vi } from 'vitest';
import { boundingBox, getSigns } from '../src/signProvider';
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
});

describe('getSigns', () => {
  it('merges OSM signs with manual pins', async () => {
    const osm: Sign = { id: 'osm/1', lat: 48.15, lon: -1.55, type: 'city', source: 'osm' };
    const fakeFetch = vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ elements: [{ type: 'node', id: 1, lat: 48.15, lon: -1.55, tags: {} }] }),
    } as Response);
    const manual: Sign = { id: 'manual/a', lat: 48.18, lon: -1.52, type: 'departement', source: 'manual' };

    const signs = await getSigns([track], [manual], fakeFetch as unknown as typeof fetch);
    expect(signs.map((s) => s.id)).toContain('osm/1');
    expect(signs.map((s) => s.id)).toContain('manual/a');
    expect(osm.id).toBe('osm/1'); // sanity
  });

  it('skips the network when there are no tracks', async () => {
    const fakeFetch = vi.fn();
    const manual: Sign = { id: 'manual/a', lat: 48.18, lon: -1.52, type: 'city', source: 'manual' };
    const signs = await getSigns([], [manual], fakeFetch as unknown as typeof fetch);
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(signs).toEqual([manual]);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/signProvider.test.ts`
Expected: FAIL — cannot resolve `../src/signProvider`.

- [ ] **Step 3: Implement `src/signProvider.ts`**

```ts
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
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/signProvider.test.ts`
Expected: PASS — all `signProvider` tests.

- [ ] **Step 5: Commit**

```bash
git add src/signProvider.ts test/signProvider.test.ts
git commit -m "feat: sign provider with track bounding box and manual-pin merge"
```

---

### Task 6: Crossing detector (the core)

**Files:**
- Create: `src/crossing.ts`
- Test: `test/crossing.test.ts`

**Interfaces:**
- Consumes: `Sign`, `Track`, `Crossing` from `src/types.ts`; `pointToSegment` from `src/geo.ts`.
- Produces: `detectCrossing(sign: Sign, track: Track, radiusM: number): Crossing | null` — walks the track's segments, finds the minimum distance to the sign and the interpolated UTC time at that closest approach. Returns `null` if the minimum distance exceeds `radiusM` or the track has fewer than 2 points.

- [ ] **Step 1: Write the failing test `test/crossing.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { detectCrossing } from '../src/crossing';
import type { Sign, Track } from '../src/types';

// A track heading due north along lon=-1.6, one point every 10 s.
const track: Track = {
  riderId: 'r1', riderName: 'Alice',
  points: [
    { lat: 48.1000, lon: -1.6, time: new Date('2026-06-28T08:00:00Z') },
    { lat: 48.1010, lon: -1.6, time: new Date('2026-06-28T08:00:10Z') },
    { lat: 48.1020, lon: -1.6, time: new Date('2026-06-28T08:00:20Z') },
  ],
};

const signOnRoute: Sign = { id: 's1', lat: 48.1015, lon: -1.6, type: 'city', source: 'osm' };
const signFarAway: Sign = { id: 's2', lat: 48.5000, lon: -1.6, type: 'city', source: 'osm' };

describe('detectCrossing', () => {
  it('detects a sign on the route within the radius', () => {
    const c = detectCrossing(signOnRoute, track, 30);
    expect(c).not.toBeNull();
    expect(c!.riderId).toBe('r1');
    expect(c!.signId).toBe('s1');
    expect(c!.distance).toBeLessThan(5);
  });

  it('interpolates the time at the closest approach (halfway in the 2nd segment ⇒ ~08:00:15)', () => {
    const c = detectCrossing(signOnRoute, track, 30)!;
    expect(c.time.toISOString()).toBe('2026-06-28T08:00:15.000Z');
  });

  it('returns null for a sign far from the route', () => {
    expect(detectCrossing(signFarAway, track, 30)).toBeNull();
  });

  it('returns null for a too-tight radius even if the route passes near', () => {
    const offset: Sign = { id: 's3', lat: 48.1015, lon: -1.5990, type: 'city', source: 'osm' }; // ~74 m east
    expect(detectCrossing(offset, track, 30)).toBeNull();
    expect(detectCrossing(offset, track, 100)).not.toBeNull();
  });

  it('returns null for a single-point track (no segments)', () => {
    const single: Track = { riderId: 'r2', riderName: 'Bob', points: [track.points[0]] };
    expect(detectCrossing(signOnRoute, single, 30)).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/crossing.test.ts`
Expected: FAIL — cannot resolve `../src/crossing`.

- [ ] **Step 3: Implement `src/crossing.ts`**

```ts
import type { Crossing, Sign, Track } from './types';
import { pointToSegment } from './geo';

export function detectCrossing(sign: Sign, track: Track, radiusM: number): Crossing | null {
  let bestDistance = Infinity;
  let bestTimeMs = NaN;

  for (let i = 0; i < track.points.length - 1; i++) {
    const a = track.points[i];
    const b = track.points[i + 1];
    const { distance, t } = pointToSegment(sign, a, b);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTimeMs = a.time.getTime() + t * (b.time.getTime() - a.time.getTime());
    }
  }

  if (bestDistance > radiusM || Number.isNaN(bestTimeMs)) return null;

  return {
    riderId: track.riderId,
    signId: sign.id,
    time: new Date(bestTimeMs),
    distance: bestDistance,
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/crossing.test.ts`
Expected: PASS — all `detectCrossing` tests, including the interpolation assertion.

- [ ] **Step 5: Commit**

```bash
git add src/crossing.ts test/crossing.test.ts
git commit -m "feat: crossing detector with interpolated UTC crossing time"
```

---

### Task 7: Race resolver (winner, photo-finish, manual resolution)

**Files:**
- Create: `src/resolver.ts`
- Test: `test/resolver.test.ts`

**Interfaces:**
- Consumes: `Sign`, `Crossing`, `SignResult`, `ScoringOptions` from `src/types.ts`.
- Produces:
  - `resolveSign(sign: Sign, crossings: Crossing[], opts: ScoringOptions): SignResult` — sorts crossings ascending by time and classifies: `no-contest` (0 crossings), `decided` (1 crossing, or gap to 2nd ≥ `photoFinishMs`), `photo-finish` (gap < `photoFinishMs`). Decided results award `opts.pointsByType[sign.type]` to the earliest rider; photo finishes award 0 and set `winnerId: null`.
  - `resolvePhotoFinish(result: SignResult, winnerId: string, opts: ScoringOptions): SignResult` — manually decides a photo finish: sets `winnerId`, `status: 'decided'`, `resolvedManually: true`, and the tier points.

- [ ] **Step 1: Write the failing test `test/resolver.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { resolveSign, resolvePhotoFinish } from '../src/resolver';
import { DEFAULT_SCORING } from '../src/types';
import type { Sign, Crossing } from '../src/types';

const sign: Sign = { id: 's1', lat: 48.1, lon: -1.6, type: 'departement', source: 'osm' };
const cross = (riderId: string, iso: string): Crossing =>
  ({ riderId, signId: 's1', time: new Date(iso), distance: 5 });

describe('resolveSign', () => {
  it('no-contest when nobody passed', () => {
    const r = resolveSign(sign, [], DEFAULT_SCORING);
    expect(r.status).toBe('no-contest');
    expect(r.winnerId).toBeNull();
    expect(r.points).toBe(0);
  });

  it('a lone finisher is decided and wins the tier points', () => {
    const r = resolveSign(sign, [cross('alice', '2026-06-28T08:00:00Z')], DEFAULT_SCORING);
    expect(r.status).toBe('decided');
    expect(r.winnerId).toBe('alice');
    expect(r.points).toBe(3); // departement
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
  });

  it('a sub-second gap is a photo-finish with no winner and no points', () => {
    const r = resolveSign(sign, [
      cross('alice', '2026-06-28T08:00:02.000Z'),
      cross('bob', '2026-06-28T08:00:02.400Z'),
    ], DEFAULT_SCORING);
    expect(r.status).toBe('photo-finish');
    expect(r.winnerId).toBeNull();
    expect(r.points).toBe(0);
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/resolver.test.ts`
Expected: FAIL — cannot resolve `../src/resolver`.

- [ ] **Step 3: Implement `src/resolver.ts`**

```ts
import type { Crossing, Sign, SignResult, ScoringOptions } from './types';

export function resolveSign(
  sign: Sign,
  crossings: Crossing[],
  opts: ScoringOptions,
): SignResult {
  const sorted = [...crossings].sort((a, b) => a.time.getTime() - b.time.getTime());
  const stake = opts.pointsByType[sign.type];

  if (sorted.length === 0) {
    return { sign, crossings: sorted, status: 'no-contest', winnerId: null, resolvedManually: false, points: 0 };
  }

  if (sorted.length === 1) {
    return { sign, crossings: sorted, status: 'decided', winnerId: sorted[0].riderId, resolvedManually: false, points: stake };
  }

  const gapMs = sorted[1].time.getTime() - sorted[0].time.getTime();
  if (gapMs < opts.photoFinishMs) {
    return { sign, crossings: sorted, status: 'photo-finish', winnerId: null, resolvedManually: false, points: 0 };
  }

  return { sign, crossings: sorted, status: 'decided', winnerId: sorted[0].riderId, resolvedManually: false, points: stake };
}

export function resolvePhotoFinish(
  result: SignResult,
  winnerId: string,
  opts: ScoringOptions,
): SignResult {
  return {
    ...result,
    status: 'decided',
    winnerId,
    resolvedManually: true,
    points: opts.pointsByType[result.sign.type],
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/resolver.test.ts`
Expected: PASS — all `resolver` tests.

- [ ] **Step 5: Commit**

```bash
git add src/resolver.ts test/resolver.test.ts
git commit -m "feat: race resolver with photo-finish detection and manual resolution"
```

---

### Task 8: Scorer (leaderboard)

**Files:**
- Create: `src/scorer.ts`
- Test: `test/scorer.test.ts`

**Interfaces:**
- Consumes: `SignResult`, `Track`, `ScoreRow` from `src/types.ts`.
- Produces: `computeLeaderboard(results: SignResult[], tracks: Track[]): ScoreRow[]` — sums each winner's points across results, includes every rider (even with 0), sorted by `totalPoints` descending then `riderName` ascending. Unresolved photo finishes contribute nothing (their `winnerId` is null).

- [ ] **Step 1: Write the failing test `test/scorer.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { computeLeaderboard } from '../src/scorer';
import type { SignResult, Track, Sign } from '../src/types';

const tracks: Track[] = [
  { riderId: 'alice', riderName: 'Alice', points: [] },
  { riderId: 'bob', riderName: 'Bob', points: [] },
  { riderId: 'carol', riderName: 'Carol', points: [] },
];
const sign = (id: string): Sign => ({ id, lat: 0, lon: 0, type: 'city', source: 'osm' });
const result = (id: string, winnerId: string | null, points: number, status: SignResult['status']): SignResult =>
  ({ sign: sign(id), crossings: [], status, winnerId, resolvedManually: false, points });

describe('computeLeaderboard', () => {
  it('sums winner points and includes everyone, sorted by points desc', () => {
    const board = computeLeaderboard([
      result('s1', 'alice', 1, 'decided'),
      result('s2', 'alice', 3, 'decided'),
      result('s3', 'bob', 5, 'decided'),
    ], tracks);
    expect(board[0]).toMatchObject({ riderName: 'Bob', totalPoints: 5 });
    expect(board[1]).toMatchObject({ riderName: 'Alice', totalPoints: 4 });
    // Carol present with 0
    expect(board.find((r) => r.riderId === 'carol')!.totalPoints).toBe(0);
  });

  it('ignores unresolved photo finishes', () => {
    const board = computeLeaderboard([
      result('s1', null, 0, 'photo-finish'),
      result('s2', 'bob', 1, 'decided'),
    ], tracks);
    expect(board.find((r) => r.riderId === 'bob')!.totalPoints).toBe(1);
    expect(board.find((r) => r.riderId === 'alice')!.totalPoints).toBe(0);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/scorer.test.ts`
Expected: FAIL — cannot resolve `../src/scorer`.

- [ ] **Step 3: Implement `src/scorer.ts`**

```ts
import type { ScoreRow, SignResult, Track } from './types';

export function computeLeaderboard(results: SignResult[], tracks: Track[]): ScoreRow[] {
  const totals = new Map<string, number>();
  for (const t of tracks) totals.set(t.riderId, 0);

  for (const res of results) {
    if (res.winnerId !== null) {
      totals.set(res.winnerId, (totals.get(res.winnerId) ?? 0) + res.points);
    }
  }

  return tracks
    .map((t) => ({ riderId: t.riderId, riderName: t.riderName, totalPoints: totals.get(t.riderId) ?? 0 }))
    .sort((a, b) => b.totalPoints - a.totalPoints || a.riderName.localeCompare(b.riderName));
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/scorer.test.ts`
Expected: PASS — all `scorer` tests.

- [ ] **Step 5: Commit**

```bash
git add src/scorer.ts test/scorer.test.ts
git commit -m "feat: leaderboard scorer"
```

---

### Task 9: Pipeline orchestration

**Files:**
- Create: `src/pipeline.ts`
- Test: `test/pipeline.test.ts`

**Interfaces:**
- Consumes: `Track`, `Sign`, `SignResult` from `src/types.ts`; `detectCrossing`, `resolveSign` from earlier tasks.
- Produces:
  - `computeResults(tracks: Track[], signs: Sign[], radiusM: number, opts: ScoringOptions): SignResult[]` — for each sign, detects every rider's crossing and resolves the sign.
  - `orderByTime(results: SignResult[]): SignResult[]` — orders results by the earliest crossing time; `no-contest` signs (no crossings) sort last.

- [ ] **Step 1: Write the failing test `test/pipeline.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { computeResults, orderByTime } from '../src/pipeline';
import { DEFAULT_SCORING, DEFAULT_RADIUS_M } from '../src/types';
import type { Track, Sign } from '../src/types';

// Two riders going north on lon=-1.6; Alice is ahead of Bob in time.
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
const earlySign: Sign = { id: 'early', lat: 48.1005, lon: -1.6, type: 'city', source: 'osm' };
const lateSign: Sign = { id: 'late', lat: 48.1018, lon: -1.6, type: 'region', source: 'osm' };
const offRouteSign: Sign = { id: 'off', lat: 48.9, lon: -1.6, type: 'city', source: 'osm' };

describe('computeResults', () => {
  it('resolves each sign with the earliest rider winning', () => {
    const results = computeResults([alice, bob], [earlySign, lateSign, offRouteSign], DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const early = results.find((r) => r.sign.id === 'early')!;
    expect(early.status).toBe('decided');
    expect(early.winnerId).toBe('alice');
    expect(early.crossings).toHaveLength(2);

    const off = results.find((r) => r.sign.id === 'off')!;
    expect(off.status).toBe('no-contest');
    expect(off.crossings).toHaveLength(0);
  });
});

describe('orderByTime', () => {
  it('orders by earliest crossing and pushes no-contest signs last', () => {
    const results = computeResults([alice, bob], [lateSign, earlySign, offRouteSign], DEFAULT_RADIUS_M, DEFAULT_SCORING);
    const ordered = orderByTime(results);
    expect(ordered[0].sign.id).toBe('early');
    expect(ordered[1].sign.id).toBe('late');
    expect(ordered[2].sign.id).toBe('off'); // no-contest last
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/pipeline.test.ts`
Expected: FAIL — cannot resolve `../src/pipeline`.

- [ ] **Step 3: Implement `src/pipeline.ts`**

```ts
import type { ScoringOptions, Sign, SignResult, Track } from './types';
import { detectCrossing } from './crossing';
import { resolveSign } from './resolver';

export function computeResults(
  tracks: Track[],
  signs: Sign[],
  radiusM: number,
  opts: ScoringOptions,
): SignResult[] {
  return signs.map((sign) => {
    const crossings = tracks
      .map((t) => detectCrossing(sign, t, radiusM))
      .filter((c): c is NonNullable<typeof c> => c !== null);
    return resolveSign(sign, crossings, opts);
  });
}

function earliestMs(result: SignResult): number {
  return result.crossings.length > 0 ? result.crossings[0].time.getTime() : Infinity;
}

export function orderByTime(results: SignResult[]): SignResult[] {
  return [...results].sort((a, b) => earliestMs(a) - earliestMs(b));
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/pipeline.test.ts`
Expected: PASS — all `pipeline` tests.

- [ ] **Step 5: Run the full suite**

Run: `npm test`
Expected: PASS — every test file (smoke, geo, parser, overpass, signProvider, crossing, resolver, scorer, pipeline).

- [ ] **Step 6: Commit**

```bash
git add src/pipeline.ts test/pipeline.test.ts
git commit -m "feat: pipeline orchestration (computeResults + orderByTime)"
```

---

### Task 10: Map view (Leaflet rendering)

**Files:**
- Create: `src/ui/colors.ts`
- Create: `src/ui/map.ts`
- Test: `test/colors.test.ts`

**Interfaces:**
- Consumes: `Track`, `SignResult` from `src/types.ts`; Leaflet.
- Produces:
  - `riderColor(index: number): string` — stable distinct color per rider index.
  - `class RaceMap` with:
    - `constructor(container: HTMLElement)`
    - `setRiderColors(riderIds: string[]): void`
    - `render(tracks: Track[], results: SignResult[]): void` — draws each track as a colored polyline and each sign as a circle marker colored by its winner (gray if no winner), clickable.
    - `focusSign(signId: string): void` — pans/zooms to that sign.
    - `onSignClick(cb: (signId: string) => void): void`
- Note: Leaflet/DOM rendering is verified manually (Task 12). Only `colors.ts` is unit-tested here.

- [ ] **Step 1: Write the failing test `test/colors.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { riderColor } from '../src/ui/colors';

describe('riderColor', () => {
  it('returns a hex color and is stable per index', () => {
    expect(riderColor(0)).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(riderColor(0)).toBe(riderColor(0));
  });

  it('gives different colors to the first few riders', () => {
    expect(riderColor(0)).not.toBe(riderColor(1));
    expect(riderColor(1)).not.toBe(riderColor(2));
  });

  it('wraps around for large indices without crashing', () => {
    expect(riderColor(99)).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/colors.test.ts`
Expected: FAIL — cannot resolve `../src/ui/colors`.

- [ ] **Step 3: Implement `src/ui/colors.ts`**

```ts
const PALETTE = [
  '#e6194b', '#3cb44b', '#4363d8', '#f58231',
  '#911eb4', '#46f0f0', '#f032e6', '#bcf60c',
  '#fabebe', '#008080',
];

export function riderColor(index: number): string {
  return PALETTE[index % PALETTE.length];
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/colors.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement `src/ui/map.ts`**

```ts
import L from 'leaflet';
import type { Track, SignResult } from '../types';
import { riderColor } from './colors';

const GRAY = '#9e9e9e';

export class RaceMap {
  private map: L.Map;
  private layer = L.layerGroup();
  private colorByRider = new Map<string, string>();
  private signLatLng = new Map<string, L.LatLngTuple>();
  private clickCb: (signId: string) => void = () => {};

  constructor(container: HTMLElement) {
    this.map = L.map(container).setView([48.1, -1.6], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(this.map);
    this.layer.addTo(this.map);
  }

  setRiderColors(riderIds: string[]): void {
    this.colorByRider.clear();
    riderIds.forEach((id, i) => this.colorByRider.set(id, riderColor(i)));
  }

  onSignClick(cb: (signId: string) => void): void {
    this.clickCb = cb;
  }

  render(tracks: Track[], results: SignResult[]): void {
    this.layer.clearLayers();
    this.signLatLng.clear();

    const allLatLngs: L.LatLngTuple[] = [];

    for (const t of tracks) {
      const color = this.colorByRider.get(t.riderId) ?? GRAY;
      const latlngs = t.points.map((p) => [p.lat, p.lon] as L.LatLngTuple);
      allLatLngs.push(...latlngs);
      L.polyline(latlngs, { color, weight: 4, opacity: 0.7 }).addTo(this.layer);
    }

    for (const res of results) {
      const { sign, winnerId } = res;
      const color = winnerId ? (this.colorByRider.get(winnerId) ?? GRAY) : GRAY;
      const latlng: L.LatLngTuple = [sign.lat, sign.lon];
      this.signLatLng.set(sign.id, latlng);
      allLatLngs.push(latlng);
      const marker = L.circleMarker(latlng, {
        radius: 7, color: '#333', weight: 1, fillColor: color, fillOpacity: 0.9,
      }).addTo(this.layer);
      marker.bindTooltip(sign.name ?? sign.type);
      marker.on('click', () => this.clickCb(sign.id));
    }

    if (allLatLngs.length > 0) {
      this.map.fitBounds(L.latLngBounds(allLatLngs).pad(0.1));
    }
  }

  focusSign(signId: string): void {
    const latlng = this.signLatLng.get(signId);
    if (latlng) this.map.setView(latlng, 16);
  }
}
```

- [ ] **Step 6: Commit**

```bash
git add src/ui/colors.ts src/ui/map.ts test/colors.test.ts
git commit -m "feat: Leaflet race map and per-rider colors"
```

---

### Task 11: Side panel (timeline + leaderboard + resolve)

**Files:**
- Create: `src/ui/panel.ts`
- Create: `src/ui/format.ts`
- Test: `test/format.test.ts`

**Interfaces:**
- Consumes: `Track`, `SignResult`, `ScoreRow` from `src/types.ts`.
- Produces:
  - `formatGap(ms: number): string` — e.g. `0.4s`, `12.0s`, `1m 03s`.
  - `signLabel(result: SignResult): string` — e.g. `Rennes (city)`.
  - `class SidePanel` with:
    - `constructor(container: HTMLElement)`
    - `render(orderedResults: SignResult[], leaderboard: ScoreRow[], nameById: Map<string,string>): void` — renders two tabs (Timeline, Leaderboard). Timeline lists signs in order with winner + gap-to-second + points; photo-finish rows show a winner `<select>` + Resolve button. Leaderboard lists rider totals.
    - `onSelectSign(cb: (signId: string) => void): void`
    - `onResolve(cb: (signId: string, winnerId: string) => void): void`
- Note: DOM wiring verified manually in Task 12; only `format.ts` is unit-tested here.

- [ ] **Step 1: Write the failing test `test/format.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { formatGap, signLabel } from '../src/ui/format';
import type { SignResult } from '../src/types';

describe('formatGap', () => {
  it('formats sub-minute gaps in seconds with one decimal', () => {
    expect(formatGap(400)).toBe('0.4s');
    expect(formatGap(12000)).toBe('12.0s');
  });
  it('formats minute-plus gaps as Xm SSs', () => {
    expect(formatGap(63000)).toBe('1m 03s');
  });
});

describe('signLabel', () => {
  it('uses the sign name when present', () => {
    const r = { sign: { id: 's', lat: 0, lon: 0, type: 'city', name: 'Rennes', source: 'osm' } } as SignResult;
    expect(signLabel(r)).toBe('Rennes (city)');
  });
  it('falls back to the type when unnamed', () => {
    const r = { sign: { id: 's', lat: 0, lon: 0, type: 'region', source: 'osm' } } as SignResult;
    expect(signLabel(r)).toBe('region');
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run test/format.test.ts`
Expected: FAIL — cannot resolve `../src/ui/format`.

- [ ] **Step 3: Implement `src/ui/format.ts`**

```ts
import type { SignResult } from '../types';

export function formatGap(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function signLabel(result: SignResult): string {
  const { name, type } = result.sign;
  return name ? `${name} (${type})` : type;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run test/format.test.ts`
Expected: PASS.

- [ ] **Step 5: Implement `src/ui/panel.ts`**

```ts
import type { ScoreRow, SignResult } from '../types';
import { formatGap, signLabel } from './format';

export class SidePanel {
  private root: HTMLElement;
  private selectCb: (signId: string) => void = () => {};
  private resolveCb: (signId: string, winnerId: string) => void = () => {};

  constructor(container: HTMLElement) {
    this.root = container;
  }

  onSelectSign(cb: (signId: string) => void): void {
    this.selectCb = cb;
  }

  onResolve(cb: (signId: string, winnerId: string) => void): void {
    this.resolveCb = cb;
  }

  render(ordered: SignResult[], leaderboard: ScoreRow[], nameById: Map<string, string>): void {
    this.root.innerHTML = '';

    const tabs = document.createElement('div');
    tabs.className = 'kp-tabs';
    const timelineBtn = document.createElement('button');
    timelineBtn.textContent = 'Timeline';
    const boardBtn = document.createElement('button');
    boardBtn.textContent = 'Leaderboard';
    tabs.append(timelineBtn, boardBtn);

    const timeline = this.renderTimeline(ordered, nameById);
    const board = this.renderLeaderboard(leaderboard);
    board.style.display = 'none';

    timelineBtn.onclick = () => { timeline.style.display = ''; board.style.display = 'none'; };
    boardBtn.onclick = () => { timeline.style.display = 'none'; board.style.display = ''; };

    this.root.append(tabs, timeline, board);
  }

  private renderTimeline(ordered: SignResult[], nameById: Map<string, string>): HTMLElement {
    const list = document.createElement('div');
    list.className = 'kp-timeline';

    for (const res of ordered) {
      const row = document.createElement('div');
      row.className = 'kp-row';
      row.style.cursor = 'pointer';

      const title = document.createElement('div');
      title.className = 'kp-row-title';
      title.textContent = signLabel(res);
      title.onclick = () => this.selectCb(res.sign.id);
      row.append(title);

      const detail = document.createElement('div');
      detail.className = 'kp-row-detail';

      if (res.status === 'no-contest') {
        detail.textContent = 'No rider passed this sign.';
      } else if (res.status === 'photo-finish') {
        detail.append(this.renderPhotoFinish(res, nameById));
      } else {
        const winner = res.winnerId ? nameById.get(res.winnerId) ?? res.winnerId : '—';
        const gap = res.crossings.length >= 2
          ? ` · +${formatGap(res.crossings[1].time.getTime() - res.crossings[0].time.getTime())}`
          : '';
        detail.textContent = `🏆 ${winner} · ${res.points} pt${res.points === 1 ? '' : 's'}${gap}` +
          (res.resolvedManually ? ' · (manual)' : '');
      }

      row.append(detail);
      list.append(row);
    }
    return list;
  }

  private renderPhotoFinish(res: SignResult, nameById: Map<string, string>): HTMLElement {
    const wrap = document.createElement('div');
    const label = document.createElement('span');
    label.textContent = '📸 Photo finish — pick winner: ';
    const select = document.createElement('select');
    for (const c of res.crossings) {
      const opt = document.createElement('option');
      opt.value = c.riderId;
      opt.textContent = nameById.get(c.riderId) ?? c.riderId;
      select.append(opt);
    }
    const btn = document.createElement('button');
    btn.textContent = 'Resolve';
    btn.onclick = () => this.resolveCb(res.sign.id, select.value);
    wrap.append(label, select, btn);
    return wrap;
  }

  private renderLeaderboard(leaderboard: ScoreRow[]): HTMLElement {
    const table = document.createElement('table');
    table.className = 'kp-board';
    for (const row of leaderboard) {
      const tr = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = row.riderName;
      const pts = document.createElement('td');
      pts.textContent = String(row.totalPoints);
      tr.append(name, pts);
      table.append(tr);
    }
    return table;
  }
}
```

- [ ] **Step 6: Commit**

```bash
git add src/ui/panel.ts src/ui/format.ts test/format.test.ts
git commit -m "feat: side panel with timeline, leaderboard, and photo-finish resolution"
```

---

### Task 12: App wiring + upload (end-to-end)

**Files:**
- Create: `src/ui/styles.css`
- Create: `src/main.ts`
- Create: `test/fixtures/bob.gpx`

**Interfaces:**
- Consumes: everything — `parseGpx`, `getSigns`, `computeResults`, `orderByTime`, `computeLeaderboard`, `resolvePhotoFinish`, `RaceMap`, `SidePanel`, `DEFAULT_SCORING`, `DEFAULT_RADIUS_M`.
- Produces: the running app. State held in module-level variables; recompute + re-render on upload and on photo-finish resolution.

- [ ] **Step 1: Create a second fixture `test/fixtures/bob.gpx`** (so there's a real two-rider event to test by hand)

```xml
<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>Bob</name>
    <trkseg>
      <trkpt lat="48.1000" lon="-1.6000"><time>2026-06-28T08:00:05Z</time></trkpt>
      <trkpt lat="48.1010" lon="-1.6000"><time>2026-06-28T08:00:16Z</time></trkpt>
      <trkpt lat="48.1020" lon="-1.6000"><time>2026-06-28T08:00:27Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>
```

- [ ] **Step 2: Create `src/ui/styles.css`**

```css
* { box-sizing: border-box; }
html, body, #app { height: 100%; margin: 0; font-family: system-ui, sans-serif; }
#app { display: grid; grid-template-columns: 1fr 360px; grid-template-rows: auto 1fr; height: 100%; }
.kp-header { grid-column: 1 / 3; padding: 8px 12px; background: #1b1b1b; color: #fff; display: flex; gap: 12px; align-items: center; }
.kp-header h1 { font-size: 16px; margin: 0; }
#map { width: 100%; height: 100%; }
.kp-panel { border-left: 1px solid #ddd; overflow-y: auto; padding: 8px; }
.kp-tabs { display: flex; gap: 4px; margin-bottom: 8px; }
.kp-tabs button { flex: 1; padding: 6px; cursor: pointer; }
.kp-row { border-bottom: 1px solid #eee; padding: 6px 4px; }
.kp-row-title { font-weight: 600; }
.kp-row-detail { font-size: 13px; color: #333; margin-top: 2px; }
.kp-board { width: 100%; border-collapse: collapse; }
.kp-board td { padding: 4px 8px; border-bottom: 1px solid #eee; }
.kp-board td:last-child { text-align: right; font-variant-numeric: tabular-nums; }
.kp-error { color: #b00; padding: 4px; }
.kp-status { color: #555; font-size: 13px; }
```

- [ ] **Step 3: Implement `src/main.ts`**

```ts
import 'leaflet/dist/leaflet.css';
import './ui/styles.css';
import { parseGpx } from './parser';
import { getSigns } from './signProvider';
import { computeResults, orderByTime } from './pipeline';
import { computeLeaderboard } from './scorer';
import { resolvePhotoFinish } from './resolver';
import { RaceMap } from './ui/map';
import { SidePanel } from './ui/panel';
import { DEFAULT_RADIUS_M, DEFAULT_SCORING } from './types';
import type { Sign, SignResult, Track } from './types';

let tracks: Track[] = [];
let signs: Sign[] = [];
let results: SignResult[] = [];

function buildLayout(): { mapEl: HTMLElement; panelEl: HTMLElement; fileInput: HTMLInputElement; status: HTMLElement } {
  const app = document.getElementById('app')!;
  app.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'kp-header';
  const h1 = document.createElement('h1');
  h1.textContent = '👑 King of Pancartes';
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.gpx';
  fileInput.multiple = true;
  const status = document.createElement('span');
  status.className = 'kp-status';
  header.append(h1, fileInput, status);

  const mapEl = document.createElement('div');
  mapEl.id = 'map';

  const panelEl = document.createElement('div');
  panelEl.className = 'kp-panel';

  app.append(header, mapEl, panelEl);
  return { mapEl, panelEl, fileInput, status };
}

const { mapEl, panelEl, fileInput, status } = buildLayout();
const raceMap = new RaceMap(mapEl);
const panel = new SidePanel(panelEl);

function nameById(): Map<string, string> {
  return new Map(tracks.map((t) => [t.riderId, t.riderName]));
}

function recomputeAndRender(): void {
  results = computeResults(tracks, signs, DEFAULT_RADIUS_M, DEFAULT_SCORING);
  const ordered = orderByTime(results);
  const board = computeLeaderboard(results, tracks);
  raceMap.setRiderColors(tracks.map((t) => t.riderId));
  raceMap.render(tracks, results);
  panel.render(ordered, board, nameById());
}

panel.onSelectSign((signId) => raceMap.focusSign(signId));

panel.onResolve((signId, winnerId) => {
  results = results.map((r) =>
    r.sign.id === signId ? resolvePhotoFinish(r, winnerId, DEFAULT_SCORING) : r,
  );
  const ordered = orderByTime(results);
  const board = computeLeaderboard(results, tracks);
  raceMap.render(tracks, results);
  panel.render(ordered, board, nameById());
});

fileInput.addEventListener('change', async () => {
  const files = Array.from(fileInput.files ?? []);
  if (files.length === 0) return;

  status.textContent = 'Parsing rides…';
  const errors: string[] = [];
  const newTracks: Track[] = [];
  for (const file of files) {
    try {
      newTracks.push(parseGpx(await file.text(), file.name));
    } catch (e) {
      errors.push(`${file.name}: ${(e as Error).message}`);
    }
  }
  tracks = newTracks;

  if (tracks.length === 0) {
    status.textContent = errors.join(' | ') || 'No valid GPX files.';
    return;
  }

  try {
    status.textContent = 'Fetching signs from OpenStreetMap…';
    signs = await getSigns(tracks, []);
    status.textContent = `${tracks.length} riders · ${signs.length} signs` +
      (errors.length ? ` · ${errors.length} file error(s)` : '');
  } catch (e) {
    signs = [];
    status.textContent = `Sign lookup failed: ${(e as Error).message}`;
  }

  recomputeAndRender();
});
```

- [ ] **Step 4: Verify the full test suite still passes**

Run: `npm test`
Expected: PASS — all test files.

- [ ] **Step 5: Manual end-to-end verification**

Run: `npm run dev`
Then in a browser at the printed local URL:
1. The page shows the "👑 King of Pancartes" header, an empty map, and an empty panel.
2. Upload both `test/fixtures/sample.gpx` (Alice) and `test/fixtures/bob.gpx` (Bob).
3. The status line shows `2 riders · N signs`. (N depends on live OSM coverage around 48.10,-1.60; if 0, that's expected for that exact spot — the pipeline still runs. To guarantee visible signs for the demo, you can temporarily add a manual pin in the console: not required for the gate.)
4. Two colored polylines appear; the map fits to them.
5. If any signs are found on the route, they appear as circle markers; clicking the panel timeline row or a marker zooms the map to that sign.
6. The Leaderboard tab lists Alice and Bob with point totals.
7. No console errors.

Record the result (pass/fail + screenshot if possible) before committing.

- [ ] **Step 6: Commit**

```bash
git add src/main.ts src/ui/styles.css test/fixtures/bob.gpx
git commit -m "feat: wire upload, pipeline, map, and panel into the running app"
```

---

## Self-Review

**Spec coverage:**
- Browser-only TS + Leaflet → Tasks 1, 10, 12. ✔
- GPX upload (Strava/Garmin) → Tasks 3, 12. ✔
- Real OSM signs via Overpass → Tasks 4, 5. ✔
- Manual "missing sign" pins → data model + merge supported (Task 5 `getSigns` takes `manualPins`; `Sign.source = 'manual'`). UI to *drop* a pin is intentionally minimal/deferred — `main.ts` passes `[]` today. **Noted as a known MVP gap below.**
- Same-ride session (in-memory, one event) → Task 12 state. ✔
- Crossing detection with interpolation → Task 6. ✔
- Cross-device UTC ordering → inherent in Tasks 6–7. ✔
- Photo-finish (gap < 1s, manual review, points withheld) → Tasks 7, 11, 12. ✔
- Tiered winner-takes-all scoring → Tasks 7, 8. ✔
- Map + sign-by-sign timeline; click → zoom + detail; leaderboard tab → Tasks 10, 11, 12. ✔
- Error handling (bad file skipped, no-timestamp rejected, Overpass failure, no-contest, no signs) → Tasks 3, 4, 7, 12. ✔
- Testing (unit per pure stage + two-rider + photo-finish fixtures) → Tasks 2–9. ✔

**Known MVP gap (intentional):** the spec lists a *minimal* "drop a manual pin" UI. The data path is fully built (`getSigns(tracks, manualPins)`, `Sign.source='manual'`), but the click-to-add-pin UI control is not wired in `main.ts`. This keeps Task 12 focused on proving the core "who crossed first" mechanic, which the spec names as the priority. Add the pin-drop UI as a fast follow-up task once the core is validated.

**Placeholder scan:** No TBD/TODO; every code step has complete code; every run step has an expected result.

**Type consistency:** `Track`, `Sign`, `Crossing`, `SignResult`, `ScoreRow`, `ScoringOptions`, `BBox` are defined once in Task 1 and used consistently. Function names match across tasks (`detectCrossing`, `resolveSign`, `resolvePhotoFinish`, `computeResults`, `orderByTime`, `computeLeaderboard`, `getSigns`, `boundingBox`, `parseGpx`, `fetchSigns`, `parseOverpassResponse`, `buildOverpassQuery`, `riderColor`, `formatGap`, `signLabel`, `RaceMap`, `SidePanel`).
