# Entry-Sign Detection — Design

**Date:** 2026-06-28
**Status:** Approved (brainstorming)
**Builds on:** the King of Pancartes MVP (see `2026-06-28-king-of-pancartes-mvp-design.md`).

## Purpose

In the game, a sprint happens only when **entering** a town — never when leaving
it. The MVP currently scores any city-limit sign a rider passes, which wrongly
includes exit signs and the opposite side of the road. This change restricts
scoring to **entry crossings only**, inferred from the rider's direction of
travel relative to the town centre.

## Problem / Data Reality

Verified against ~745 real `traffic_sign=city_limit` nodes in the Rennes region
via the Overpass API:

- `traffic_sign=city_limit` is effectively universal; the French entry/exit
  codes `FR:EB10`/`FR:EB20` are **almost never** present.
- Direction metadata is nearly absent: ~12/745 have `traffic_sign:direction`,
  ~4 have `direction`, ~6% have `city_limit=begin/end`.
- Town **`name`** is well populated (741/745).

**Conclusion:** the signs themselves cannot tell us entry vs exit. We must infer
it from the rider's heading relative to the town interior.

For the interior reference, OSM **`place` nodes** (`place=city|town|village|
hamlet|locality`) are abundant (≈1,459 in the same bbox) and mark the settlement
centre. Naive name matching hit 65%; the misses were almost all hyphen/space/
accent differences (`vern sur seiche` vs `Vern-sur-Seiche`) plus a hamlet/
lieu-dit long tail — so normalized matching pushes real-town coverage much
higher.

## Real-world sign configurations (from the rider)

1. **Entry sign only** — common.
2. **Back-to-back on one pole** — entry on the front, barred exit on the back,
   at the *same location*. Safe to collapse.
3. **Two signs, one on each side of the road** — entry for this direction, exit
   for the opposite direction, at *different positions* (~road width apart). Do
   **not** merge positions (would misplace the finish line); keep the entry one.

The entry sign **is the finish line** of the sprint.

## Approach

Decide "is this rider entering?" by comparing the rider's heading at the
crossing to the direction toward the **town centre**. Only entry crossings are
eligible to be scored.

### Town centre — fallback chain
1. **Matched `place` node** (primary). Match the sign's town name to a place
   name via normalized comparison (fold case, accents, hyphens, spaces,
   apostrophes). Query places in the same union Overpass request — no extra
   round-trip.
2. **Sign-centroid** (fallback) — only when the town has **≥3** signs in range.
   (Two signs can both sit at one edge, e.g. an entry/exit pair, putting the
   centroid on the boundary rather than the centre; ≥3 is far more likely to
   span edges and land centrally.)
3. **Low-confidence default** — if neither resolves, keep the crossing but flag
   it `lowConfidence` (entry assumed). Never silently drop a sprint.

### Classification pipeline (per rider, per sign)
1. **Detect crossing + heading.** Extend the detector so that, at the
   closest-approach segment, it also returns the rider's **heading** (segment
   bearing) and the closest-point position.
2. **Classify entering vs leaving.** With heading vector `h` and the vector from
   the sign to the town centre `c`: entering iff `dot(h, c) > 0` (moving toward
   the interior). `dot < 0` → leaving (discarded). Near-zero (ambiguous) →
   keep, flag `lowConfidence`.
3. **Collapse same-pole signs.** Merge signs of the same town within ~5 m of
   each other into one node before detection (handles config #2).
4. **Disambiguate a same-edge pair** (config #3). If a rider has two
   entering-crossings for the same town within a few seconds, keep the one on
   the rider's **right** (France) as the line and drop the other — without
   merging positions. A *lone* sign is never dropped by the side test, so GPS
   noise cannot kill a real sprint.
5. **Resolve & score** as today, over surviving entry crossings only. Pure-exit
   signs receive no entry crossings → `no-contest` → hidden.

## Architecture / Modules

Keeps the existing pure-pipeline-with-edges structure.

- **`overpass.ts`** (modify) — union query also fetches `place` nodes; parse them
  into `Place { name, lat, lon }`. Returns signs and places.
- **`towns.ts`** (new) — `normalizeName(s): string`; group signs by normalized
  town; `resolveTownCentre(townSigns, places): LatLon | null` implementing the
  fallback chain (place match → ≥3-sign centroid → null).
- **`direction.ts`** (new) — pure helpers:
  - `bearing(a: LatLon, b: LatLon): number` (degrees).
  - `isEntering(headingDeg, signPos, centre): boolean` (dot-product test).
  - `sideOfRoad(headingDeg, riderPos, signPos): 'left' | 'right'` (cross-product).
- **`crossing.ts`** (modify) — detector also returns `heading` and the
  closest-point position.
- **`pipeline.ts`** (modify) — new classification/collapse/disambiguation stage
  between detection and resolution.

## Data Model Changes

```ts
type Place = { name: string; lat: number; lon: number };

// Crossing gains:
type Crossing = {
  riderId: string;
  signId: string;
  time: Date;
  distance: number;
  heading: number;        // NEW: degrees, rider bearing at closest approach
};

// SignResult gains:
type SignResult = {
  // …existing fields…
  lowConfidence: boolean;  // NEW: town centre undetermined; entry assumed
};
```

Town centre is computed in the pipeline, not stored on `Sign`.

## UI

- Low-confidence entries get a ⚠️ marker in the timeline and can be dismissed
  (the same affordance pattern as a photo finish).
- Pure-leaving signs do not appear (no-contest, as today).
- No other layout changes.

## Error Handling / Edge Cases

- **Town with no place match and <3 signs:** `lowConfidence` entry (assumed),
  flagged for review.
- **Ambiguous heading (near-perpendicular to centre):** keep, flag
  `lowConfidence`.
- **Lone sign on the wrong apparent side (GPS noise):** never dropped — the
  side test only discards within a same-edge pair.
- **Place query returns nothing / Overpass error:** falls back to centroid/
  low-confidence; the app still renders (consistent with existing Overpass
  error handling).
- **Ride starts or ends inside a town:** the direction test (vs centre) still
  classifies correctly, unlike a first-crossing-wins heuristic.

## Testing

All new logic is pure-function and unit-tested, matching the existing engine:

- **Name normalization** — the real hyphen/accent/space cases
  (`vern sur seiche` ⇄ `Vern-sur-Seiche`).
- **Town centre fallback chain** — place match; ≥3-sign centroid; the ≥3 rule
  (2 signs → no centroid, low-confidence); no-data → null.
- **`bearing`** — known cardinal directions.
- **`isEntering`** — rider heading toward centre = true; away = false;
  perpendicular = low-confidence path.
- **Same-pole collapse** — two coincident same-town signs → one.
- **Right-side pair disambiguation** — two signs straddling the road → the
  right-side one is kept as the line; and a lone sign is never dropped by the
  side test.
- **Pipeline integration** — a synthetic ride entering one town and leaving
  another: only the entry is scored; the exit is `no-contest`.

## Out of Scope (unchanged from MVP)

- The manual "drop a missing sign" UI.
- Persistence, accounts, backend.
- Using `place` nodes as sprint targets (they are only a direction reference).
