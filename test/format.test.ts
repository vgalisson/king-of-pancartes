import { describe, it, expect } from 'vitest';
import { formatGap, signLabel, formatClock } from '../src/ui/format';
import type { SignResult } from '../src/types';

describe('formatGap', () => {
  it('formats sub-minute gaps in seconds with one decimal', () => {
    expect(formatGap(400)).toBe('0.4s');
    expect(formatGap(12000)).toBe('12.0s');
  });
  it('formats minute-plus gaps as Xm SSs', () => {
    expect(formatGap(63000)).toBe('1m 03s');
  });
});

describe('signLabel', () => {
  it('uses the sign name when present', () => {
    const r = { sign: { id: 's', lat: 0, lon: 0, type: 'city', name: 'Rennes', source: 'osm' } } as SignResult;
    expect(signLabel(r)).toBe('Rennes (city)');
  });
  it('falls back to the type when unnamed', () => {
    const r = { sign: { id: 's', lat: 0, lon: 0, type: 'region', source: 'osm' } } as SignResult;
    expect(signLabel(r)).toBe('region');
  });
});

describe('formatClock', () => {
  it('formats epoch ms as UTC HH:MM:SS', () => {
    expect(formatClock(Date.UTC(2026, 5, 26, 9, 43, 24))).toBe('09:43:24');
  });
});
