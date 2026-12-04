import { describe, expect, it } from 'vitest';

import { computePixelRatio, rendererSettings } from './QualityTier.ts';

describe('computePixelRatio', () => {
  it.each([
    // [device pixel ratio, tier, expected]
    [3, 'low', 1],
    [3, 'medium', 1.5],
    [3, 'high', 2],
    [1, 'high', 1],
    [1.25, 'medium', 1.25],
    [0.9, 'medium', 0.9],
  ] as const)('DPR %s with tier %s → %s', (dpr, tier, expected) => {
    expect(computePixelRatio(dpr, tier)).toBe(expected);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('falls back to 1 for DPR %s', (dpr) => {
    expect(computePixelRatio(dpr, 'high')).toBe(1);
  });
});

describe('rendererSettings', () => {
  it('disables antialiasing only on the low tier', () => {
    expect(rendererSettings('low').antialias).toBe(false);
    expect(rendererSettings('medium').antialias).toBe(true);
    expect(rendererSettings('high').antialias).toBe(true);
  });

  it('asks for the discrete GPU only on the high tier', () => {
    expect(rendererSettings('medium').powerPreference).toBe('default');
    expect(rendererSettings('high').powerPreference).toBe('high-performance');
  });
});
