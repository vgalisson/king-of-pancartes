import type { Crossing, LatLon, Place, ScoringOptions, Sign, SignResult, Track } from './types';
import { detectCrossing } from './crossing';
import { resolveSign } from './resolver';
import { haversine } from './geo';
import { groupSignsByTown, townKey, resolveTownCentre } from './towns';
import { classifyDirection, sideOfRoad } from './direction';

const SAME_POLE_M = 5;
const SAME_EDGE_MS = 15_000;

type Entry = { sign: Sign; crossing: Crossing };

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

  // 1. Gather entering crossings (sign + crossing). Track per-sign ambiguity: a sign is
  //    low-confidence if its town centre is null OR one of THAT sign's own crossings is ambiguous.
  const lowConfSigns = new Set<string>();
  const crossedSigns = new Set<string>(); // signs a rider physically passed, regardless of direction
  const entries: Entry[] = [];
  for (const sign of collapsed) {
    const key = townKey(sign);
    const centre = centreByTown.get(key) ?? null;
    for (const track of tracks) {
      const crossing = detectCrossing(sign, track, radiusM);
      if (!crossing) continue;
      crossedSigns.add(sign.id);
      if (centre === null) {
        entries.push({ sign, crossing }); // can't determine direction → assume entry (low-confidence)
        continue;
      }
      const dir = classifyDirection(crossing.heading, sign, centre);
      if (dir === 'leaving') continue;
      if (dir === 'ambiguous') lowConfSigns.add(sign.id);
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
    const centre = centreByTown.get(townKey(sign)) ?? null;
    const lowConfidence = centre === null || lowConfSigns.has(sign.id);
    return { ...resolveSign(sign, bySign.get(sign.id) ?? [], opts), lowConfidence, crossed: crossedSigns.has(sign.id) };
  });
}

// Two entering-crossings of the same town by one rider within SAME_EDGE_MS are treated as
// one town-edge passage (the entry/exit sign pair), collapsed to a single scored sprint.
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

function earliestMs(result: SignResult): number {
  return result.crossings.length > 0 ? result.crossings[0].time.getTime() : Infinity;
}

export function orderByTime(results: SignResult[]): SignResult[] {
  return [...results].sort((a, b) => earliestMs(a) - earliestMs(b));
}
