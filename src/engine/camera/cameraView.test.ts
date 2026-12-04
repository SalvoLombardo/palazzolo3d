import { describe, expect, it } from 'vitest';

import { assertValidConstraints, type OrbitConstraints } from './cameraView.ts';

const valid: OrbitConstraints = {
  minDistance: 5,
  maxDistance: 100,
  maxPolarAngleDeg: 85,
  bounds: { center: [0, 0, 0], radius: 40 },
};

describe('assertValidConstraints', () => {
  it('accepts coherent constraints', () => {
    expect(() => {
      assertValidConstraints(valid);
    }).not.toThrow();
  });

  it.each<[string, Partial<OrbitConstraints>]>([
    ['zero min distance', { minDistance: 0 }],
    ['max below min', { maxDistance: 4 }],
    ['NaN distance', { maxDistance: Number.NaN }],
    ['polar angle at 90° (camera could reach the ground)', { maxPolarAngleDeg: 90 }],
    ['negative polar angle', { maxPolarAngleDeg: -10 }],
    ['negative bounds radius', { bounds: { center: [0, 0, 0], radius: -1 } }],
  ])('rejects %s', (_case, change) => {
    expect(() => {
      assertValidConstraints({ ...valid, ...change });
    }).toThrow();
  });
});
