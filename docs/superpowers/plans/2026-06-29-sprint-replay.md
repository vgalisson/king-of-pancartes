# Sprint Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replay each contested sprint on the map — all riders as animated, clock-synced dots with play/pause + scrubber + speed and a live distance-to-sign / crossing-order readout.

**Architecture:** A pure module (`src/replay.ts`) computes the time window, interpolates a rider's position at any instant, and orders crossings — all unit-tested. A side-effecting `ReplayController` (`src/ui/replay.ts`) owns a Leaflet layer of moving dots, the `requestAnimationFrame` loop, and the overlay DOM, mirroring how `RaceMap` isolates Leaflet today. The panel gains a ▶ Replay button per contested row; `main.ts` wires it to a single live controller built from the synced tracks.

**Tech Stack:** TypeScript, Vite, Vitest (jsdom), Leaflet. Native `requestAnimationFrame` for animation.

## Global Constraints

- Browser-only; **no new dependencies** beyond TypeScript/Vite/Vitest/Leaflet.
- The replay reads the **clock-synchronised** tracks (`synchronizeTracks` output), so the animation matches the scoring verdict.
- Reuse `haversine(a, b)` from `src/geo.ts`; do not add a distance helper.
- Default lead-in **30 s**, presets **10 / 30 / 60 s**; tail fixed at **5 s**; speeds **1× / 2× / 4×**.
- Replay is offered only for **contested** signs (`status` `decided` or `photo-finish`), never for `no-contest`.
- Absolute times display in **UTC** (`HH:MM:SS`) — deterministic and matching the GPX timestamps.
- Pure `replay.ts` + `formatClock` are unit-tested. `ReplayController` is thin imperative glue verified manually, like `RaceMap` (which has no tests).
- Pure functions only in `src/replay.ts`; all Leaflet/DOM/rAF side effects live in `src/ui/replay.ts`.

---

### Task 1: Pure replay module + clock formatter

**Files:**
- Create: `src/replay.ts`
- Create: `test/replay.test.ts`
- Modify: `src/ui/format.ts` (add `formatClock`)
- Modify: `test/format.test.ts` (add `formatClock` cases; update import)

**Interfaces:**
- Consumes: `Crossing`, `LatLon`, `Track` from `src/types.ts`; `Crossing.time: Date`, `Track.points: GeoPoint[]` where `GeoPoint = LatLon & { time: Date }`.
- Produces:
  - `replayWindow(crossings: Crossing[], tracks: Track[], leadInMs: number, tailMs: number): { startMs: number; endMs: number }`
  - `interpolatePosition(track: Track, tMs: number): LatLon | null`
  - `crossingOrder(crossings: Crossing[]): { riderId: string; timeMs: number }[]`
  - `formatClock(ms: number): string` (in `src/ui/format.ts`)

- [ ] **Step 1: Write the failing tests**

Create `test/replay.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { replayWindow, interpolatePosition, crossingOrder } from '../src/replay';
import type { Crossing, Track } from '../src/types';

const track = (riderId: string, pts: [number, number, number][]): Track => ({
  riderId, riderName: riderId,
  points: pts.map(([lat, lon, ms]) => ({ lat, lon, time: new Date(ms) })),
});
const crossing = (riderId: string, ms: number): Crossing =>
  ({ riderId, signId: 's', time: new Date(ms), distance: 0, heading: 0, at: { lat: 0, lon: 0 } });

describe('replayWindow', () => {
  const tracks = [track('a', [[0, 0, 0], [0, 0, 300_000]])]; // data spans 0..300s

  it('spans earliest crossing − lead-in to latest crossing + tail', () => {
    const w = replayWindow([crossing('a', 100_000), crossing('b', 120_000)], tracks, 30_000, 5_000);
    expect(w.startMs).toBe(70_000);
    expect(w.endMs).toBe(125_000);
  });

  it('clamps to the available GPS range', () => {
    const w = replayWindow([crossing('a', 100_000)], tracks, 200_000, 500_000);
    expect(w.startMs).toBe(0);       // 100k − 200k = −100k → clamp to 0
    expect(w.endMs).toBe(300_000);   // 100k + 500k → clamp to 300k
  });

  it('handles a lone crossing (earliest = latest)', () => {
    const w = replayWindow([crossing('a', 100_000)], tracks, 10_000, 5_000);
    expect(w.startMs).toBe(90_000);
    expect(w.endMs).toBe(105_000);
  });
});

describe('interpolatePosition', () => {
  const t = track('a', [[48.0, -1.0, 0], [48.0, -0.998, 1000]]); // +0.002 lon over 1s

  it('lerps to the segment midpoint', () => {
    const p = interpolatePosition(t, 500)!;
    expect(p.lat).toBeCloseTo(48.0, 9);
    expect(p.lon).toBeCloseTo(-0.999, 9);
  });

  it('returns the exact sample when t hits a point', () => {
    expect(interpolatePosition(t, 0)).toEqual({ lat: 48.0, lon: -1.0 });
  });

  it('returns null outside the recorded range', () => {
    expect(interpolatePosition(t, -1)).toBeNull();
    expect(interpolatePosition(t, 1001)).toBeNull();
  });
});

describe('crossingOrder', () => {
  it('sorts crossings ascending by time', () => {
    const order = crossingOrder([crossing('b', 200), crossing('a', 100)]);
    expect(order.map((o) => o.riderId)).toEqual(['a', 'b']);
    expect(order[0].timeMs).toBe(100);
  });
});
```

In `test/format.test.ts`, change the import line `import { formatGap, signLabel } from '../src/ui/format';` to:

```ts
import { formatGap, signLabel, formatClock } from '../src/ui/format';
```

and append:

```ts
describe('formatClock', () => {
  it('formats epoch ms as UTC HH:MM:SS', () => {
    expect(formatClock(Date.UTC(2026, 5, 26, 9, 43, 24))).toBe('09:43:24');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/replay.test.ts test/format.test.ts`
Expected: FAIL — `replay.ts` does not exist; `formatClock` is not exported.

- [ ] **Step 3: Implement `src/replay.ts`**

```ts
import type { Crossing, LatLon, Track } from './types';

export type ReplayWindow = { startMs: number; endMs: number };

// Window = [earliest crossing − leadIn, latest crossing + tail], each clamped to
// the union time-range of all track points so the scrubber never covers an
// instant with no rider on screen. `crossings` is non-empty for a contested sign.
export function replayWindow(
  crossings: Crossing[],
  tracks: Track[],
  leadInMs: number,
  tailMs: number,
): ReplayWindow {
  const times = crossings.map((c) => c.time.getTime());
  const first = Math.min(...times);
  const last = Math.max(...times);

  let minPt = Infinity;
  let maxPt = -Infinity;
  for (const t of tracks) {
    for (const p of t.points) {
      const ms = p.time.getTime();
      if (ms < minPt) minPt = ms;
      if (ms > maxPt) maxPt = ms;
    }
  }

  return {
    startMs: Math.max(first - leadInMs, minPt),
    endMs: Math.min(last + tailMs, maxPt),
  };
}

// Rider position at time tMs: binary-search the point with the greatest time
// <= tMs, then linearly interpolate to the next point. Null when tMs is before
// the first or after the last recorded point (the dot is hidden then).
export function interpolatePosition(track: Track, tMs: number): LatLon | null {
  const pts = track.points;
  if (pts.length === 0) return null;
  if (tMs < pts[0].time.getTime() || tMs > pts[pts.length - 1].time.getTime()) return null;

  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].time.getTime() <= tMs) lo = mid;
    else hi = mid - 1;
  }
  const a = pts[lo];
  if (lo >= pts.length - 1) return { lat: a.lat, lon: a.lon };
  const b = pts[lo + 1];
  const ta = a.time.getTime();
  const tb = b.time.getTime();
  const f = tb === ta ? 0 : (tMs - ta) / (tb - ta);
  return { lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon) };
}

// Crossing times ascending, for the readout's running order.
export function crossingOrder(crossings: Crossing[]): { riderId: string; timeMs: number }[] {
  return crossings
    .map((c) => ({ riderId: c.riderId, timeMs: c.time.getTime() }))
    .sort((a, b) => a.timeMs - b.timeMs);
}
```

- [ ] **Step 4: Implement `formatClock` in `src/ui/format.ts`**

Append to `src/ui/format.ts`:

```ts
// Wall-clock time of day in UTC (HH:MM:SS). UTC keeps it deterministic across
// machines and matches the timestamps stored in the GPX exports.
export function formatClock(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run test/replay.test.ts test/format.test.ts`
Expected: PASS (all cases). Then `npx tsc --noEmit` → no errors.

- [ ] **Step 6: Commit**

```bash
git add src/replay.ts test/replay.test.ts src/ui/format.ts test/format.test.ts
git commit -m "feat: pure sprint-replay helpers (window, interpolation, order) + UTC clock formatter"
```

---

### Task 2: Panel ▶ Replay button + map accessor

**Files:**
- Modify: `src/ui/panel.ts` (add `onReplay` callback + ▶ button on contested rows)
- Modify: `src/ui/map.ts` (add `getMap()` accessor)
- Modify: `src/ui/styles.css` (add `.kp-replay-btn`)

**Interfaces:**
- Consumes: existing `SidePanel.renderTimeline(contested, nameById)`; existing `kp-row-top` flex class.
- Produces:
  - `SidePanel.onReplay(cb: (signId: string) => void): void`
  - `RaceMap.getMap(): L.Map`

This task has no unit test (the panel and map are untested glue today). Its deliverable is verified manually: contested rows show a ▶ Replay button, "not passed" rows do not, and the build is clean.

- [ ] **Step 1: Add `getMap()` to `RaceMap`**

In `src/ui/map.ts`, add this method to the `RaceMap` class (e.g. directly after the constructor):

```ts
  // Exposes the Leaflet map so the replay controller can animate on the same view.
  getMap(): L.Map {
    return this.map;
  }
```

- [ ] **Step 2: Add the replay callback field and registrar to `SidePanel`**

In `src/ui/panel.ts`, add the field alongside the other private callbacks (near `toggleAllMapCb`):

```ts
  private replayCb: (signId: string) => void = () => {};
```

and add the registrar method next to `onToggleMapAll`:

```ts
  // Start the on-map replay for a contested sign.
  onReplay(cb: (signId: string) => void): void {
    this.replayCb = cb;
  }
```

- [ ] **Step 3: Add the ▶ Replay button to contested rows**

In `src/ui/panel.ts`, in `renderTimeline`, replace the row-building block that currently is:

```ts
    for (const res of contested) {
      const row = document.createElement('div');
      row.className = 'kp-row';
      row.style.cursor = 'pointer';

      const title = document.createElement('div');
      title.className = 'kp-row-title';
      title.textContent = signLabel(res);
      title.onclick = () => this.selectCb(res.sign.id);
      row.append(title);
```

with (put the title and a replay button on one flex line; keep the rest of the loop unchanged):

```ts
    for (const res of contested) {
      const row = document.createElement('div');
      row.className = 'kp-row';

      const head = document.createElement('div');
      head.className = 'kp-row-top';

      const title = document.createElement('div');
      title.className = 'kp-row-title';
      title.style.cursor = 'pointer';
      title.textContent = signLabel(res);
      title.onclick = () => this.selectCb(res.sign.id);

      const replayBtn = document.createElement('button');
      replayBtn.className = 'kp-replay-btn';
      replayBtn.textContent = '▶ Replay';
      replayBtn.onclick = () => this.replayCb(res.sign.id);

      head.append(title, replayBtn);
      row.append(head);
```

The remainder of the loop (the `detail` block and `row.append(detail); list.append(row);`) stays exactly as-is.

- [ ] **Step 4: Add button styling**

Append to `src/ui/styles.css`:

```css
.kp-replay-btn { flex: 0 0 auto; font-size: 12px; padding: 1px 8px; cursor: pointer; }
```

- [ ] **Step 5: Verify build and manual behaviour**

Run: `npx tsc --noEmit` → no errors. Run: `npm test` → still 80 passing (no behaviour changed in tested code).
Manual: `npm run dev`, upload two rides; confirm each contested sprint row shows a **▶ Replay** button and the "Not passed" rows do not. Clicking ▶ does nothing yet (handler wired in Task 3) and must not error.

- [ ] **Step 6: Commit**

```bash
git add src/ui/panel.ts src/ui/map.ts src/ui/styles.css
git commit -m "feat: add ▶ Replay button to contested rows and expose the Leaflet map"
```

---

### Task 3: ReplayController + main wiring

**Files:**
- Create: `src/ui/replay.ts` (`ReplayController`)
- Modify: `src/ui/styles.css` (replay bar + readout styles)
- Modify: `src/main.ts` (store synced tracks; wire `onReplay`; exit replay on re-upload)

**Interfaces:**
- Consumes: `replayWindow`, `interpolatePosition`, `crossingOrder` from `src/replay.ts`; `formatClock` from `src/ui/format.ts`; `haversine` from `src/geo.ts`; `riderColor` from `src/ui/colors.ts`; `RaceMap.getMap()` and `RaceMap.focusSign(signId)`; `SidePanel.onReplay(cb)`; `synchronizeTracks(tracks)` output (`{ tracks, syncs }`).
- Produces:
  - `ReplayController` constructed with `ReplayDeps { map: L.Map; tracks: Track[]; sign: Sign; crossings: Crossing[]; colorByRider: Map<string,string>; nameById: Map<string,string>; onExit: () => void }`, with a public `destroy(): void`.

No unit test (imperative Leaflet/DOM/rAF glue). Verified manually in the dev server.

- [ ] **Step 1: Implement `src/ui/replay.ts`**

Create `src/ui/replay.ts`:

```ts
import L from 'leaflet';
import type { Crossing, Sign, Track } from '../types';
import { haversine } from '../geo';
import { replayWindow, interpolatePosition, crossingOrder } from '../replay';
import { formatClock } from './format';

const DEFAULT_LEAD_IN_MS = 30_000;
const TAIL_MS = 5_000;
const LEAD_IN_PRESETS_MS = [10_000, 30_000, 60_000];
const SPEEDS = [1, 2, 4];

export type ReplayDeps = {
  map: L.Map;
  tracks: Track[];            // clock-synced
  sign: Sign;
  crossings: Crossing[];      // this sign's crossings (ascending)
  colorByRider: Map<string, string>;
  nameById: Map<string, string>;
  onExit: () => void;         // called after the user closes the replay
};

export class ReplayController {
  private readonly d: ReplayDeps;
  private readonly order: { riderId: string; timeMs: number }[];

  private leadInMs = DEFAULT_LEAD_IN_MS;
  private startMs = 0;
  private endMs = 0;
  private currentMs = 0;
  private playing = false;
  private speed = 1;
  private rafId: number | null = null;
  private lastTs = 0;

  private layer = L.layerGroup();
  private dots = new Map<string, L.CircleMarker>();
  private rows = new Map<string, { dist: HTMLElement; stamp: HTMLElement }>();

  private bar!: HTMLElement;
  private readout!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private scrubber!: HTMLInputElement;
  private timeLabel!: HTMLElement;
  private speedBtns: { s: number; el: HTMLButtonElement }[] = [];
  private leadBtns: { ms: number; el: HTMLButtonElement }[] = [];
  private readonly keyHandler: (e: KeyboardEvent) => void;

  constructor(deps: ReplayDeps) {
    this.d = deps;
    this.order = crossingOrder(deps.crossings);

    this.computeWindow();
    this.currentMs = this.startMs;

    this.buildDots();
    this.buildBar();
    this.buildReadout();
    this.layer.addTo(this.d.map);

    this.keyHandler = (e) => { if (e.key === 'Escape') this.exit(); };
    document.addEventListener('keydown', this.keyHandler);

    this.updateScene();
  }

  private computeWindow(): void {
    const w = replayWindow(this.d.crossings, this.d.tracks, this.leadInMs, TAIL_MS);
    this.startMs = w.startMs;
    this.endMs = w.endMs;
  }

  private buildDots(): void {
    for (const t of this.d.tracks) {
      const color = this.d.colorByRider.get(t.riderId) ?? '#888';
      const marker = L.circleMarker([0, 0], {
        radius: 7, color: '#222', weight: 2, fillColor: color, fillOpacity: 1,
      });
      const label = document.createElement('span');
      label.textContent = this.d.nameById.get(t.riderId) ?? t.riderId;
      marker.bindTooltip(label, { permanent: true, direction: 'right', offset: [8, 0] });
      this.dots.set(t.riderId, marker);
    }
  }

  private buildBar(): void {
    const bar = document.createElement('div');
    bar.className = 'kp-replay-bar';

    this.playBtn = document.createElement('button');
    this.playBtn.textContent = '▶';
    this.playBtn.onclick = () => this.togglePlay();

    this.scrubber = document.createElement('input');
    this.scrubber.type = 'range';
    this.scrubber.className = 'kp-replay-scrub';
    this.scrubber.min = String(this.startMs);
    this.scrubber.max = String(this.endMs);
    this.scrubber.step = '100';
    this.scrubber.value = String(this.currentMs);
    this.scrubber.oninput = () => this.scrubTo(Number(this.scrubber.value));

    this.timeLabel = document.createElement('span');
    this.timeLabel.className = 'kp-replay-time';

    const speeds = document.createElement('span');
    speeds.className = 'kp-replay-speeds';
    for (const s of SPEEDS) {
      const b = document.createElement('button');
      b.textContent = `${s}×`;
      b.onclick = () => this.setSpeed(s);
      this.speedBtns.push({ s, el: b });
      speeds.append(b);
    }

    const lead = document.createElement('span');
    lead.className = 'kp-replay-lead';
    lead.append(document.createTextNode('lead-in'));
    for (const ms of LEAD_IN_PRESETS_MS) {
      const b = document.createElement('button');
      b.textContent = `${ms / 1000}s`;
      b.onclick = () => this.setLeadIn(ms);
      this.leadBtns.push({ ms, el: b });
      lead.append(b);
    }

    const exit = document.createElement('button');
    exit.textContent = '✕';
    exit.onclick = () => this.exit();

    bar.append(this.playBtn, this.scrubber, this.timeLabel, speeds, lead, exit);
    L.DomEvent.disableClickPropagation(bar);
    L.DomEvent.disableScrollPropagation(bar);
    this.d.map.getContainer().append(bar);
    this.bar = bar;

    this.markActive();
  }

  private buildReadout(): void {
    const panel = document.createElement('div');
    panel.className = 'kp-replay-readout';

    const title = document.createElement('div');
    title.className = 'kp-replay-readout-title';
    title.textContent = this.d.sign.name ?? this.d.sign.type;
    panel.append(title);

    for (const t of this.d.tracks) {
      const row = document.createElement('div');
      row.className = 'kp-replay-row';

      const sw = document.createElement('span');
      sw.className = 'kp-swatch';
      sw.style.background = this.d.colorByRider.get(t.riderId) ?? '#888';

      const name = document.createElement('span');
      name.className = 'kp-replay-name';
      name.textContent = this.d.nameById.get(t.riderId) ?? t.riderId;

      const dist = document.createElement('span');
      dist.className = 'kp-replay-dist';

      const stamp = document.createElement('span');
      stamp.className = 'kp-replay-stamp';

      row.append(sw, name, dist, stamp);
      panel.append(row);
      this.rows.set(t.riderId, { dist, stamp });
    }

    L.DomEvent.disableClickPropagation(panel);
    this.d.map.getContainer().append(panel);
    this.readout = panel;
  }

  private markActive(): void {
    for (const { s, el } of this.speedBtns) el.classList.toggle('active', s === this.speed);
    for (const { ms, el } of this.leadBtns) el.classList.toggle('active', ms === this.leadInMs);
  }

  private updateScene(): void {
    for (const t of this.d.tracks) {
      const pos = interpolatePosition(t, this.currentMs);
      const marker = this.dots.get(t.riderId)!;
      if (pos) {
        marker.setLatLng([pos.lat, pos.lon]);
        if (!this.layer.hasLayer(marker)) this.layer.addLayer(marker);
      } else if (this.layer.hasLayer(marker)) {
        this.layer.removeLayer(marker);
      }
      const row = this.rows.get(t.riderId)!;
      row.dist.textContent = pos ? `${Math.round(haversine(pos, this.d.sign))} m` : '—';
    }

    for (const o of this.order) {
      const row = this.rows.get(o.riderId);
      if (row) row.stamp.textContent = this.currentMs >= o.timeMs ? `✓ ${formatClock(o.timeMs)}` : '';
    }

    this.scrubber.value = String(this.currentMs);
    this.timeLabel.textContent = formatClock(this.currentMs);
  }

  private togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  private play(): void {
    if (this.currentMs >= this.endMs) this.currentMs = this.startMs; // replay from the top
    this.playing = true;
    this.playBtn.textContent = '⏸';
    this.lastTs = 0;
    this.rafId = requestAnimationFrame((ts) => this.frame(ts));
  }

  private pause(): void {
    this.playing = false;
    this.playBtn.textContent = '▶';
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private frame(ts: number): void {
    if (!this.playing) return;
    if (this.lastTs === 0) this.lastTs = ts;
    this.currentMs += (ts - this.lastTs) * this.speed;
    this.lastTs = ts;
    if (this.currentMs >= this.endMs) {
      this.currentMs = this.endMs;
      this.updateScene();
      this.pause();
      return;
    }
    this.updateScene();
    this.rafId = requestAnimationFrame((t) => this.frame(t));
  }

  private scrubTo(ms: number): void {
    this.pause();
    this.currentMs = ms;
    this.updateScene();
  }

  private setSpeed(s: number): void {
    this.speed = s;
    this.markActive();
  }

  private setLeadIn(ms: number): void {
    this.leadInMs = ms;
    this.computeWindow();
    this.currentMs = Math.min(Math.max(this.currentMs, this.startMs), this.endMs);
    this.scrubber.min = String(this.startMs);
    this.scrubber.max = String(this.endMs);
    this.markActive();
    this.updateScene();
  }

  private exit(): void {
    this.destroy();
    this.d.onExit();
  }

  // Remove all replay artefacts and stop the loop, restoring the pre-replay map.
  destroy(): void {
    this.pause();
    document.removeEventListener('keydown', this.keyHandler);
    this.d.map.removeLayer(this.layer);
    this.layer.clearLayers();
    this.bar.remove();
    this.readout.remove();
  }
}
```

- [ ] **Step 2: Add replay overlay styles**

Append to `src/ui/styles.css`:

```css
.kp-replay-bar { position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 1000;
  display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px;
  background: rgba(27,27,27,0.92); color: #fff; font-size: 13px; }
.kp-replay-bar button { background: #2a2a2a; color: #fff; border: 1px solid #555;
  border-radius: 4px; padding: 3px 8px; cursor: pointer; }
.kp-replay-bar button.active { background: #4363d8; border-color: #4363d8; }
.kp-replay-scrub { flex: 1; }
.kp-replay-time { font-variant-numeric: tabular-nums; min-width: 64px; text-align: center; }
.kp-replay-speeds, .kp-replay-lead { display: inline-flex; gap: 4px; align-items: center; }
.kp-replay-readout { position: absolute; top: 12px; left: 12px; z-index: 1000;
  background: rgba(255,255,255,0.95); border: 1px solid #ccc; border-radius: 8px;
  padding: 8px 10px; font-size: 13px; min-width: 190px; }
.kp-replay-readout-title { font-weight: 600; margin-bottom: 4px; }
.kp-replay-row { display: flex; align-items: center; gap: 6px; padding: 2px 0; }
.kp-replay-name { flex: 1; }
.kp-replay-dist { font-variant-numeric: tabular-nums; color: #333; min-width: 48px; text-align: right; }
.kp-replay-stamp { color: #1a7f37; font-variant-numeric: tabular-nums; min-width: 74px; text-align: right; }
```

- [ ] **Step 3: Wire the controller in `src/main.ts`**

Add the import near the other UI imports:

```ts
import { ReplayController } from './ui/replay';
```

Add module state next to the existing `let syncs` / `let shownOnMap` declarations:

```ts
let syncedTracks: Track[] = []; // clock-synced tracks, reused by the replay
let replay: ReplayController | null = null;
```

In `recomputeAndRender`, where the synced tracks are computed, capture them and tear down any open replay. Replace:

```ts
  const synced = synchronizeTracks(tracks);
  syncs = synced.syncs;
  results = computeResults(synced.tracks, signs, places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
```

with:

```ts
  if (replay) { replay.destroy(); replay = null; } // a recompute invalidates the open replay
  const synced = synchronizeTracks(tracks);
  syncs = synced.syncs;
  syncedTracks = synced.tracks;
  results = computeResults(synced.tracks, signs, places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
```

Add the replay handler alongside the other `panel.on…` registrations (e.g. after `panel.onToggleMapAll(...)`):

```ts
panel.onReplay((signId) => {
  if (replay) { replay.destroy(); replay = null; }
  const result = results.find((r) => r.sign.id === signId);
  if (!result || result.crossings.length === 0) return;
  raceMap.focusSign(signId);
  const colorByRider = new Map(tracks.map((t, i) => [t.riderId, riderColor(i)]));
  replay = new ReplayController({
    map: raceMap.getMap(),
    tracks: syncedTracks,
    sign: result.sign,
    crossings: result.crossings,
    colorByRider,
    nameById: nameById(),
    onExit: () => { replay = null; },
  });
});
```

(`riderColor` and `Track` are already imported in `main.ts`.)

- [ ] **Step 4: Verify build, types, and tests**

Run: `npx tsc --noEmit` → no errors.
Run: `npm test` → all tests still pass (Task 1 added cases; nothing else changed in tested code).
Run: `npx vite build` → bundles successfully.

- [ ] **Step 5: Manual verification in the dev server**

Run: `npm run dev`, upload the two rides, open the **Timeline** tab, and on a contested sprint click **▶ Replay**. Confirm:
- The map zooms to the sign; a playback bar appears at the bottom and a readout panel top-left.
- **Play** animates the dots along their tracks; **scrub** moves them to any instant and pauses; **1×/2×/4×** change speed; **lead-in 10/30/60 s** widen/narrow the run-up and the scrubber range.
- Each rider's **distance-to-sign** updates live; a **✓ crossing time** stamps the instant a rider passes; the order matches the timeline result (for the Mordelles case, Tristan stamps before Victor).
- **✕** and **Esc** exit cleanly (dots, bar, readout all gone; map interactive). Starting another replay or re-uploading exits the previous one with no leftover overlay.

- [ ] **Step 6: Commit**

```bash
git add src/ui/replay.ts src/ui/styles.css src/main.ts
git commit -m "feat: on-map sprint replay — animated synced dots, scrubber, speed, live readout"
```

---

## Notes for the implementer

- The replay deliberately consumes the **synced** tracks (`syncedTracks`), not the raw `tracks`, so the dots' arrival order matches the scoring verdict. Colors come from `riderColor(index)` over the original `tracks` order (keyed by `riderId`, so order-independent at lookup).
- `interpolatePosition` returning `null` is the single mechanism for hiding a rider who has no data at the current instant — do not special-case it elsewhere.
- `destroy()` must leave the map exactly as it was; it is called on exit, on re-upload, and before starting a different replay. There is only ever one live `ReplayController`.
