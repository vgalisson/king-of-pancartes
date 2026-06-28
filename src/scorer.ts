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
