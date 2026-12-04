import { describe, expect, it } from 'vitest';

import { computeViewport, sameViewport } from './viewport.ts';

describe('computeViewport', () => {
  it('computes aspect and capped pixel ratio for a phone in portrait', () => {
    expect(computeViewport(390, 844, 3, 'medium')).toEqual({
      width: 390,
      height: 844,
      pixelRatio: 1.5,
      aspect: 390 / 844,
    });
  });

  it.each([
    [0, 600],
    [800, 0],
    [-1, 600],
    [Number.NaN, 600],
  ])('returns undefined for an empty area %sx%s', (width, height) => {
    expect(computeViewport(width, height, 2, 'high')).toBeUndefined();
  });
});

describe('sameViewport', () => {
  const base = { width: 800, height: 600, pixelRatio: 1, aspect: 800 / 600 };

  it('compares size and pixel ratio', () => {
    expect(sameViewport(base, { ...base })).toBe(true);
    expect(sameViewport(base, { ...base, width: 801 })).toBe(false);
    expect(sameViewport(base, { ...base, pixelRatio: 2 })).toBe(false);
    expect(sameViewport(undefined, base)).toBe(false);
  });
});
