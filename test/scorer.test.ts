import { describe, it, expect } from 'vitest';
import { computeLeaderboard } from '../src/scorer';
import type { SignResult, Track, Sign } from '../src/types';

const tracks: Track[] = [
  { riderId: 'alice', riderName: 'Alice', points: [] },
  { riderId: 'bob', riderName: 'Bob', points: [] },
  { riderId: 'carol', riderName: 'Carol', points: [] },
];
const sign = (id: string): Sign => ({ id, lat: 0, lon: 0, type: 'city', source: 'osm' });
const result = (id: string, winnerId: string | null, points: number, status: SignResult['status']): SignResult =>
  ({ sign: sign(id), crossings: [], status, winnerId, resolvedManually: false, points, lowConfidence: false, crossed: false });

describe('computeLeaderboard', () => {
  it('sums winner points and includes everyone, sorted by points desc', () => {
    const board = computeLeaderboard([
      result('s1', 'alice', 1, 'decided'),
      result('s2', 'alice', 3, 'decided'),
      result('s3', 'bob', 5, 'decided'),
    ], tracks);
    expect(board[0]).toMatchObject({ riderName: 'Bob', totalPoints: 5 });
    expect(board[1]).toMatchObject({ riderName: 'Alice', totalPoints: 4 });
    // Carol present with 0
    expect(board.find((r) => r.riderId === 'carol')!.totalPoints).toBe(0);
  });

  it('ignores unresolved photo finishes', () => {
    const board = computeLeaderboard([
      result('s1', null, 0, 'photo-finish'),
      result('s2', 'bob', 1, 'decided'),
    ], tracks);
    expect(board.find((r) => r.riderId === 'bob')!.totalPoints).toBe(1);
    expect(board.find((r) => r.riderId === 'alice')!.totalPoints).toBe(0);
  });
});
