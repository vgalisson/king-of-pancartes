import { describe, it, expect } from 'vitest';
import { riderColor } from '../src/ui/colors';

describe('riderColor', () => {
  it('returns a hex color and is stable per index', () => {
    expect(riderColor(0)).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(riderColor(0)).toBe(riderColor(0));
  });

  it('gives different colors to the first few riders', () => {
    expect(riderColor(0)).not.toBe(riderColor(1));
    expect(riderColor(1)).not.toBe(riderColor(2));
  });

  it('wraps around for large indices without crashing', () => {
    expect(riderColor(99)).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});
