import type { Crossing, Sign, SignResult, ScoringOptions } from './types';

export function resolveSign(
  sign: Sign,
  crossings: Crossing[],
  opts: ScoringOptions,
): SignResult {
  const sorted = [...crossings].sort((a, b) => a.time.getTime() - b.time.getTime());
  const stake = opts.pointsByType[sign.type];

  if (sorted.length === 0) {
    return { sign, crossings: sorted, status: 'no-contest', winnerId: null, resolvedManually: false, points: 0, lowConfidence: false };
  }

  if (sorted.length === 1) {
    return { sign, crossings: sorted, status: 'decided', winnerId: sorted[0].riderId, resolvedManually: false, points: stake, lowConfidence: false };
  }

  const gapMs = sorted[1].time.getTime() - sorted[0].time.getTime();
  if (gapMs < opts.photoFinishMs) {
    return { sign, crossings: sorted, status: 'photo-finish', winnerId: null, resolvedManually: false, points: 0, lowConfidence: false };
  }

  return { sign, crossings: sorted, status: 'decided', winnerId: sorted[0].riderId, resolvedManually: false, points: stake, lowConfidence: false };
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
