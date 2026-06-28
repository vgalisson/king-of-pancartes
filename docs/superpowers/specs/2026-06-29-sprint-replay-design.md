# Sprint Replay — Design

**Date:** 2026-06-29
**Status:** Approved (brainstorming)
**Builds on:** the King of Pancartes MVP and entry-sign detection
(see `2026-06-28-king-of-pancartes-mvp-design.md`,
`2026-06-28-entry-sign-detection-design.md`), and the clock-sync fix
(`src/sync.ts`).

## Purpose

For each contested sprint, let the user **replay the race on the map** — every
rider as a moving dot along their real track — with a scrubber and animation,
to see who reached the sign first. It serves two goals at once: a fun feature,
and a debugging tool that makes the engine's "who was first" verdict visually
verifiable.

The replay reads the **clock-synchronised** tracks (`src/sync.ts`), so what the
user watches matches the scoring verdict exactly. Without sync the dots would
disagree with the result; with it, they corroborate it.

## Scope

In scope: an on-map animated replay for contested signs, with playback
controls and a live debug readout.

Out of scope (unchanged): persistence, accounts, backend; replay for
"not passed" signs (no race to show); exporting the animation.

## User Flow

1. Each **contested** sprint row in the timeline (status `decided` or
   `photo-finish`) shows a **▶ Replay** button. "Not passed" rows do not.
2. Clicking ▶ zooms the map to the sign (existing `focusSign` behaviour) and
   enters **replay mode**: a playback bar appears at the bottom of the map and
   a readout panel in a map corner.
3. The user plays/pauses, scrubs, changes speed, and adjusts the lead-in.
4. Exiting (✕ button or `Esc`) restores the normal map. Only one replay runs at
   a time; starting another replay, or uploading new files, exits the current
   one first.

## Window

- **Start** = earliest crossing time − lead-in (default **30 s**).
- **End** = latest crossing time + tail (**5 s**).
- Both clamped to the available GPS range across the shown riders, so the
  scrubber never covers dead time with no dots on screen.
- **Lead-in is adjustable** via a control in the playback bar with presets
  **10 / 30 / 60 s**. Changing it recomputes the window start (and the
  scrubber range) without leaving replay mode; the tail is automatic.

"Crossing time" comes from the sign's `SignResult.crossings` (already sorted
ascending). A lone-crossing sprint has earliest = latest.

## Riders Shown

**All riders in the session** animate, not only the contestants. A
non-contesting rider's dot moves wherever its track places it during the window
(possibly off the zoomed view) and never receives a crossing stamp. Only riders
present in this sign's `crossings` appear in the crossing-order list.

## Architecture / Modules

Keeps the existing pure-pipeline-with-edges structure: pure replay math in its
own module, side effects (Leaflet, DOM, animation loop) isolated in a
controller, consistent with how `RaceMap` isolates Leaflet today.

### `src/replay.ts` (new, pure, unit-tested)

```ts
import type { Crossing, LatLon, Track } from './types';

type ReplayWindow = { startMs: number; endMs: number };

// startMs = min(crossing.time) - leadInMs, endMs = max(crossing.time) + tailMs,
// each clamped to [minPointMs, maxPointMs] (the union range of `tracks`).
// `crossings` is non-empty for any contested sign. `tracks` is all riders.
function replayWindow(
  crossings: Crossing[],
  tracks: Track[],
  leadInMs: number,
  tailMs: number,
): ReplayWindow;

// Position of `track` at time `tMs`: binary-search the points by time, then
// linearly interpolate between the two straddling samples. Returns null when
// tMs is before the first or after the last recorded point (dot hidden).
function interpolatePosition(track: Track, tMs: number): LatLon | null;

// Crossing times for the readout's running order, ascending.
function crossingOrder(crossings: Crossing[]): { riderId: string; timeMs: number }[];
```

`distance-to-sign` reuses the existing `haversine(a, b)` from `src/geo.ts`; no
new helper.

### `ReplayController` (side-effecting; in the UI layer, e.g. `src/ui/replay.ts`)

Constructed with the Leaflet map, the synced `tracks`, the `sign`, the sign's
`crossings`, and a rider→color map. Responsibilities:

- Build and own a dedicated `L.layerGroup` of rider dots (colored
  `circleMarker`s with name labels) plus the playback-bar and readout DOM
  (absolutely positioned over the map container).
- Run the `requestAnimationFrame` loop. Each frame: advance
  `currentMs += realDeltaMs * speed`; for each rider call
  `interpolatePosition` and move or hide its dot; update the readout
  (each rider's live distance-to-sign, and a crossing stamp once `currentMs`
  passes that rider's crossing time); stop at `endMs`.
- Handle play/pause, scrub (sets `currentMs`, pauses), speed (1× / 2× / 4×),
  lead-in change (recompute window), and exit.
- `destroy()` removes the layer, the DOM, and cancels the rAF — leaving the map
  exactly as before replay.

### `src/ui/panel.ts` (modify)

Add a **▶ Replay** button to contested timeline rows and an
`onReplay(cb: (signId: string) => void)` callback, mirroring the existing
`onSelectSign` / `onResolve` / `onDismiss` pattern.

### `src/main.ts` (modify)

- Keep the synced tracks in module state (currently the result of
  `synchronizeTracks` is consumed by `computeResults` and otherwise discarded).
- Wire `panel.onReplay(signId)`: find the `SignResult` for `signId`, and if it
  has crossings, construct/replace the single active `ReplayController` from the
  synced tracks, the sign, and its crossings. Exit any existing replay first.
- Exit replay on new upload (in the file-input handler / `recomputeAndRender`).

## On-Map UI

```
┌─────────────────────────────── map ───────────────────────────────┐
│ ┌─ Mordelles ───────────────┐                                       │
│ │ Tristan   12 m   ✓ 09:43:24│   readout: live distance-to-sign,    │
│ │ Victor    31 m   ✓ 09:43:25│   crossing time stamped as each      │
│ │ Alice    140 m             │   rider passes; order fills in        │
│ └───────────────────────────┘                                       │
│                          • (dots move along tracks)                 │
│ ┌──────────────────────────────────────────────────────────────┐   │
│ │ ▶  ├────────●─────────────┤  09:43:21   1× 2× 4×  lead-in:30s ✕│   │
│ └──────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
```

- **Playback bar** (bottom, overlaid): play/pause, draggable scrubber over
  `[startMs, endMs]`, current synced time (HH:MM:SS), speed toggle
  (1× / 2× / 4×), lead-in control (10 / 30 / 60 s), exit (✕).
- **Readout panel** (corner, overlaid): one line per rider — name, current
  distance-to-sign in metres, and a ✓ + crossing time once passed. Lines order
  by crossing time as stamps arrive (the "crossing order"). Rider colors match
  their dots.
- Existing track polylines remain visible underneath so the paths are legible.

## Data Model

No changes to stored types. The replay derives everything from existing data:
synced `Track[]`, the `Sign`, and `SignResult.crossings` (`Crossing` already
carries `time`). Replay/playback state (`currentMs`, `playing`, `speed`,
`leadInMs`) lives inside `ReplayController`, not in the scoring model.

## Error Handling / Edge Cases

- **Lone-crossing sprint** (decided, one rider): window still valid
  (earliest = latest); one dot passes; one entry in the order list.
- **Rider track doesn't cover an instant:** `interpolatePosition` returns null →
  dot hidden for that span; readout shows no distance for it then.
- **Non-contesting rider:** animates from its own track, may sit off the zoomed
  view, never gets a crossing stamp.
- **Photo-finish:** both dots arrive within ~1 s; both stamps visible nearly
  together — the primary debugging payoff.
- **Lead-in pushed before all data:** window start clamps to the earliest
  available point so the scrubber always opens on a frame with ≥1 visible dot.
- **Exit / replace / re-upload:** `destroy()` guarantees the map, layers, and
  DOM return to the pre-replay state with no leaked rAF loop.

## Testing

Unit tests (Vitest, matching the existing engine tests) cover the pure module:

- **`interpolatePosition`** — midpoint of a segment returns the lerped point;
  querying exactly at a sample returns that sample; before-first / after-last
  returns null.
- **`replayWindow`** — start/end from crossing times and lead-in/tail; the
  clamp to available GPS range; lone-crossing (earliest = latest).
- **`crossingOrder`** — ascending by time, one entry per crossing.

The `ReplayController` is thin imperative glue over Leaflet/DOM/rAF and is not
unit-tested, consistent with `RaceMap` having no tests today. Verify it manually
in the dev server (play, scrub, speed, lead-in change, exit, re-upload).

## Dependencies

None beyond the current stack (TypeScript, Vite, Vitest, Leaflet). Animation
uses the browser's native `requestAnimationFrame`.
