import { describe, expect, it } from 'vitest';

import {
  applyAspect,
  CAMERA_FAR_M,
  CAMERA_FOV_DEG,
  CAMERA_NEAR_M,
  createCamera,
} from './createCamera.ts';

describe('createCamera', () => {
  it('creates a perspective camera with the documented lens and clipping planes', () => {
    const camera = createCamera();
    expect(camera.fov).toBe(CAMERA_FOV_DEG);
    expect(camera.near).toBe(CAMERA_NEAR_M);
    expect(camera.far).toBe(CAMERA_FAR_M);
    // Rapporto far/near moderato per la precisione del depth buffer.
    expect(camera.far / camera.near).toBeLessThanOrEqual(10_000);
  });
});

describe('applyAspect', () => {
  it('updates aspect and the projection matrix', () => {
    const camera = createCamera();
    const before = camera.projectionMatrix.clone();

    applyAspect(camera, 2);

    expect(camera.aspect).toBe(2);
    expect(camera.projectionMatrix.equals(before)).toBe(false);
    // Elemento [0] della matrice di proiezione prospettica = 1 / (tan(fov/2) · aspect).
    const expected = 1 / (Math.tan(((CAMERA_FOV_DEG / 2) * Math.PI) / 180) * 2);
    expect(camera.projectionMatrix.elements[0]).toBeCloseTo(expected, 10);
  });
});
