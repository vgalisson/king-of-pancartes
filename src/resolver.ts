import type { Crossing, Sign, SignResult, ScoringOptions } from './types';

export function resolveSign(
  sign: Sign,
  crossings: Crossing[],
  opts: ScoringOptions,
): SignResult {
  const sorted = [...crossings].sort((a, b) => a.time.getTime() - b.time.getTime());
  const stake = opts.pointsByType[sign.type];

  // `crossed` reflects whether any entry crossing survived here; the pipeline overrides it
  // with the authoritative any-direction value so no-contest signs can report leaving-only.
  if (sorted.length === 0) {
    return { sign, crossings: sorted, status: 'no-contest', winnerId: null, resolvedManually: false, points: 0, lowConfidence: false, crossed: false };
  }

  if (sorted.length === 1) {
    return { sign, crossings: sorted, status: 'decided', winnerId: sorted[0].riderId, resolvedManually: false, points: stake, lowConfidence: false, crossed: true };
  }

  const gapMs = sorted[1].time.getTime() - sorted[0].time.getTime();
  if (gapMs < opts.photoFinishMs) {
    return { sign, crossings: sorted, status: 'photo-finish', winnerId: null, resolvedManually: false, points: 0, lowConfidence: false, crossed: true };
  }

  return { sign, crossings: sorted, status: 'decided', winnerId: sorted[0].riderId, resolvedManually: false, points: stake, lowConfidence: false, crossed: true };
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
