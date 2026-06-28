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
