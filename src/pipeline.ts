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
