import { describe, it, expect } from 'vitest';
import { bearing, classifyDirection, sideOfRoad } from '../src/direction';

describe('bearing', () => {
  it('is ~0° going due north', () => {
    expect(bearing({ lat: 48.0, lon: -1.6 }, { lat: 48.01, lon: -1.6 })).toBeCloseTo(0, 0);
  });
  it('is ~90° going due east', () => {
    expect(bearing({ lat: 48.0, lon: -1.6 }, { lat: 48.0, lon: -1.59 })).toBeCloseTo(90, 0);
  });
  it('is ~180° going due south', () => {
    expect(bearing({ lat: 48.0, lon: -1.6 }, { lat: 47.99, lon: -1.6 })).toBeCloseTo(180, 0);
  });
});

describe('classifyDirection', () => {
  const sign = { lat: 48.0, lon: -1.6 };
  const centreNorth = { lat: 48.05, lon: -1.6 }; // town centre is north of the sign

  it('entering when heading toward the centre', () => {
    expect(classifyDirection(0, sign, centreNorth)).toBe('entering'); // heading north
  });
  it('leaving when heading away from the centre', () => {
    expect(classifyDirection(180, sign, centreNorth)).toBe('leaving'); // heading south
  });
  it('ambiguous when heading roughly perpendicular', () => {
    expect(classifyDirection(90, sign, centreNorth)).toBe('ambiguous'); // heading east
  });
});

describe('sideOfRoad', () => {
  const from = { lat: 48.0, lon: -1.6 };
  it('a sign to the east is on the right when heading north', () => {
    expect(sideOfRoad(0, from, { lat: 48.0, lon: -1.599 })).toBe('right');
  });
  it('a sign to the west is on the left when heading north', () => {
    expect(sideOfRoad(0, from, { lat: 48.0, lon: -1.601 })).toBe('left');
  });
});
