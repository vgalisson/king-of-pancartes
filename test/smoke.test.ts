import { describe, it, expect } from 'vitest';
import { DEFAULT_SCORING, DEFAULT_RADIUS_M } from '../src/types';

describe('toolchain + types', () => {
  it('exposes scoring defaults', () => {
    expect(DEFAULT_RADIUS_M).toBe(30);
    expect(DEFAULT_SCORING.pointsByType.country).toBe(10);
  });

  it('has a working DOMParser (jsdom env)', () => {
    const doc = new DOMParser().parseFromString('<a>hi</a>', 'application/xml');
    expect(doc.getElementsByTagName('a')[0].textContent).toBe('hi');
  });
});
