# King of Pancartes — MVP Design

**Date:** 2026-06-28
**Status:** Approved (brainstorming)

## Purpose

A visualization tool for a cycling game. When riding, cyclists sprint to be
first to reach a road sign — a *pancarte*: city, département, région, or country
entry signs. After a group ride, everyone uploads their ride export and the tool
determines who reached each sign first and awards points.

This document specifies the **MVP**, whose single goal is to prove the core
mechanic works on real ride exports: **reliably telling who crossed a given sign
first.** Everything else is presentation.

## Scope

### In scope (MVP)
- **Browser-only** web app — TypeScript + Leaflet. No backend, no database, no
  infrastructure. Everything runs client-side.
- Upload **GPX** files (the common export from both Strava and Garmin) for a
  single group ride / event.
- Source **real physical signs** from OpenStreetMap via the Overpass API.
- Detect, for each sign, which rider passed it first (interpolated UTC time).
- **Tiered winner-takes-all** scoring.
- Primary view: **map + sign-by-sign timeline panel** (with a leaderboard tab).
- Minimal **"missing sign" pin**: drop a pin and pick a tier when OSM lacks a sign.

### Out of scope (deliberately — YAGNI)
- User accounts, authentication.
- Database / persistence across sessions. One event in-memory; refresh = clean slate.
- Strava / Garmin OAuth API integration (file upload only).
- FIT / TCX formats (GPX only).
- Mobile-optimized UI.
- Writing contributions back to OSM.
- Comparing riders across different events / all-time boards.

### Future (post-MVP, not now)
- Python backend + web UI.
- Persistence of events, riders, results over time.
- OSM write-back for manually added signs.
- Richer manual sign placement.

## Key Decisions

- **Signs = real physical signs only.** Admin boundary crossings were rejected:
  nobody sprints for an invisible legal line, only for a sign they can see.
- **Same ride session.** Riders are grouped into one event; within that event,
  whoever hits each sign first wins. Riders who passed a sign on different days
  do not compete.
- **Tiered winner-takes-all scoring** (tunable defaults): City = 1, Département
  = 3, Région = 5, Country = 10.
- **Cross-device timing is trusted.** GPS timestamps are satellite-synced UTC,
  so comparing timestamps across riders' devices is valid to sub-second. This is
  the fact that makes "who was first" solvable without absolute calibration.
- **Photo finishes go to manual review.** GPS can't reliably resolve gaps under
  ~1 s (see *Timing Precision Limit* below), so the tool does not guess: such
  sprints are flagged contested and a human picks the winner in the UI. The
  riders saw it in real life.

## Timing Precision Limit

Two effects bound how finely we can order riders:

1. **Sampling rate** — devices typically record at 1 Hz, so raw timestamps land
   on whole seconds. Interpolation (below) recovers a sub-second *estimate* of
   the crossing instant from where the rider was closest to the sign between two
   1-second points.
2. **Position accuracy** — each GPS point is good to ~3–5 m. At sprint speed
   (~40 km/h ≈ 11 m/s), that is ~±0.3–0.5 s of timing uncertainty, and two
   devices may err differently at the same instant.

Consequence: gaps ≥ ~1 s are callable with confidence; gaps below that are
within the noise floor and **cannot** be resolved from GPS alone. Those become
photo finishes (manual review). The 1 s threshold is tunable.

## Honest Risk: Sign Coverage

OSM tags physical entry signs as nodes (e.g. `traffic_sign=city_limit`,
`traffic_sign=FR:EB10` for *entrée d'agglomération*, often carrying the town
`name`).

- **City signs:** decent OSM coverage — the MVP proves itself here.
- **Département / Région / Country signs:** rarely mapped as physical nodes. The
  engine treats all four tiers identically, but in most areas only city signs
  will appear until others are added as manual pins.

Expectation: the MVP validates the mechanic primarily on **city-limit signs**.

## Architecture

A six-stage pipeline, each stage independently testable. Pure functions where
possible; side effects (network, DOM) isolated to the edges.

```
GPX files → [Parser] → Tracks
                          ↓
              [Sign Provider] ← Overpass API (OSM) + manual pins
                          ↓
        Tracks × Signs → [Crossing Detector] → Crossings
                          ↓
                   [Race Resolver] → winner per sign + points
                          ↓
                       [Scorer] → leaderboard
                          ↓
                         [UI] → map + timeline/leaderboard panel
```

### Units

**Parser** — GPX → `Track`. Rider name from GPX metadata `<name>`, else the
filename (editable in the UI). Discards points without a timestamp.

**Sign Provider** — Given the union bounding box of all tracks (buffered),
queries Overpass for sign nodes; merges manually added "missing sign" pins.
Caches results to avoid re-querying. Returns `Sign[]`.

**Crossing Detector** — *the core*. For each (sign, track):
- Walk consecutive track segments; compute the perpendicular distance from the
  sign to each segment (haversine-based).
- Keep the global minimum distance across the whole track.
- If that minimum < radius **R** (default 30 m; tunable — accounts for GPS noise
  and sign-to-road offset), the rider passed the sign.
- Compute the crossing **timestamp** by linear interpolation between the two GPS
  points of the closest segment (so a 1 Hz trace doesn't lose ~11 m of precision
  at speed).
- Returns `Crossing | null` (null = rider's track never came within R).

**Race Resolver** — Per sign, collect all riders' crossings, sort by timestamp,
and assign a `status`:
- `decided` — clear leader (single finisher, or gap to 2nd ≥ threshold). Winner
  and points assigned automatically.
- `photo-finish` — top two within the threshold (default 1 s). **No automatic
  winner**; awaits manual resolution. Points are withheld until resolved.
- `no-contest` — zero riders passed the sign. No winner, no points.

Manual resolution of a photo finish (a human choosing the winner in the UI) sets
the winner and awards the points.

**Scorer** — Aggregates winner points per rider into a leaderboard.

**UI** — Leaflet map showing all routes and sign markers colored by winner.
Right-hand panel with two tabs:
- **Timeline:** signs in chronological order; selecting one zooms the map to it
  and shows the sprint detail (arrival order, time gaps, points awarded). A
  `photo-finish` sign is visibly flagged and offers a **resolve** control to pick
  the winner; the leaderboard updates on resolution.
- **Leaderboard:** per-rider totals (excludes unresolved photo finishes).

## Data Model

```ts
type GeoPoint = { lat: number; lon: number; time: Date };

type Track = {
  riderId: string;        // stable id
  riderName: string;      // editable display name
  points: GeoPoint[];     // timestamped, chronological
};

type SignType = 'city' | 'departement' | 'region' | 'country';

type Sign = {
  id: string;
  lat: number;
  lon: number;
  type: SignType;
  name?: string;          // e.g. town name from OSM
  source: 'osm' | 'manual';
};

type Crossing = {
  riderId: string;
  signId: string;
  time: Date;             // interpolated UTC crossing time
  distance: number;       // min distance to sign, meters
};

type SignResult = {
  sign: Sign;
  crossings: Crossing[];                          // sorted by time
  status: 'decided' | 'photo-finish' | 'no-contest';
  winnerId: string | null;                        // null while photo-finish unresolved, or no-contest
  resolvedManually: boolean;                      // true if a human decided a photo finish
  points: number;                                 // awarded only once a winner exists
};

type ScoreRow = { riderId: string; riderName: string; totalPoints: number };
```

## Data Flow

1. User uploads GPX files for one event; assigns/edits rider names.
2. Parser produces `Track[]`.
3. Sign Provider computes the union bbox, queries Overpass, merges manual pins → `Sign[]`.
4. Crossing Detector computes `Crossing | null` for every (sign, track).
5. Race Resolver builds `SignResult[]` (winner + points + photo-finish flag).
6. Scorer builds the leaderboard from winning crossings.
7. UI renders the map and the timeline/leaderboard panel.

## Error Handling

- **Malformed / non-GPX file:** skip with a clear per-file error; continue with
  the rest.
- **GPX with no timestamps:** reject (the whole mechanic needs time); tell the user.
- **Overpass unavailable / rate-limited:** surface an error and allow retry;
  manual pins still work.
- **Sign passed by zero riders:** `no-contest` (no winner, no points).
- **Photo finish (top two within threshold):** no auto-winner; flagged for
  manual resolution, points withheld until resolved.
- **No signs found in bbox:** prompt the user to add manual pins.

## Testing

- Unit tests for the pure stages (Parser, Crossing Detector, Race Resolver,
  Scorer) with synthetic fixtures — including the precision-critical
  interpolation and the near-tie / photo-finish logic.
- A realistic fixture: two synthetic tracks passing one sign seconds apart, to
  assert correct winner ordering.
- Photo-finish fixture: two tracks passing within the threshold, to assert
  `status === 'photo-finish'`, no auto-winner, and that manual resolution awards
  the points correctly.
- Sign Provider tested against a recorded/mocked Overpass response (no live
  network in tests).
