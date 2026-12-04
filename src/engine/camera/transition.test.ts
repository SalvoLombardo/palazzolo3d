import { describe, expect, it } from 'vitest';

import type { CameraView } from './cameraView.ts';
import { easeInOutCubic, interpolateView, transitionDurationSeconds } from './transition.ts';

const from: CameraView = { position: [0, 10, 40], target: [0, 0, 0] };
const to: CameraView = { position: [20, 30, 0], target: [10, 0, -10] };

describe('easeInOutCubic', () => {
  it('starts at 0, ends at 1 and is symmetric around the middle', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
    expect(easeInOutCubic(0.25) + easeInOutCubic(0.75)).toBeCloseTo(1);
  });

  it('is slow at the ends and fast in the middle', () => {
    expect(easeInOutCubic(0.1)).toBeLessThan(0.1);
    expect(easeInOutCubic(0.9)).toBeGreaterThan(0.9);
  });

  it('clamps values outside 0..1', () => {
    expect(easeInOutCubic(-1)).toBe(0);
    expect(easeInOutCubic(2)).toBe(1);
  });
});

describe('interpolateView', () => {
  it('returns the start and the end views at 0 and 1', () => {
    expect(interpolateView(from, to, 0)).toEqual(from);
    expect(interpolateView(from, to, 1)).toEqual(to);
  });

  it('moves position and target together, halfway at the middle', () => {
    const middle = interpolateView(from, to, 0.5);
    expect(middle.position[0]).toBeCloseTo(10);
    expect(middle.position[1]).toBeCloseTo(20);
    expect(middle.target[2]).toBeCloseTo(-5);
  });
});

describe('transitionDurationSeconds', () => {
  it('is zero when nothing moves', () => {
    expect(transitionDurationSeconds(from, from)).toBe(0);
  });

  it('grows with the longest movement, within limits', () => {
    const short = transitionDurationSeconds(from, { ...from, target: [1, 0, 0] });
    const medium = transitionDurationSeconds(from, to);
    const far = transitionDurationSeconds(from, { position: [5000, 10, 40], target: [0, 0, 0] });

    expect(short).toBeGreaterThanOrEqual(0.6);
    expect(medium).toBeGreaterThan(short);
    expect(far).toBe(2);
  });
});
