import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  Scene,
  Vector3,
  type Material,
} from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { EngineContext } from '../core/Engine.ts';
import { assertValidConstraints } from '../camera/cameraView.ts';
import {
  buildTestScene,
  TEST_SCENE_BOOKMARKS,
  TEST_SCENE_CAMERA,
  testScene,
  type TestScene,
} from './testScene.ts';

function meshesOf(scene: TestScene): Mesh[] {
  return scene.root.children.filter((child): child is Mesh => child instanceof Mesh);
}

function meshNamed(scene: TestScene, name: string): Mesh {
  const mesh = meshesOf(scene).find((candidate) => candidate.name === name);
  if (mesh === undefined) throw new Error(`No mesh named ${name}`);
  mesh.updateMatrixWorld();
  return mesh;
}

describe('buildTestScene', () => {
  it('contains a ground, a few solids, a hemisphere light and a sun', () => {
    const scene = buildTestScene();
    const names = meshesOf(scene).map((mesh) => mesh.name);

    expect(names).toEqual(['ground', 'block', 'column', 'dome', 'north-marker']);
    expect(scene.root.children.some((child) => child instanceof HemisphereLight)).toBe(true);
    expect(scene.root.children.some((child) => child instanceof DirectionalLight)).toBe(true);
  });

  it('lays the ground flat, facing up (+Y)', () => {
    const ground = meshNamed(buildTestScene(), 'ground');
    // La normale locale del piano è +Z; dopo la rotazione deve puntare verso l'alto.
    const normal = new Vector3(0, 0, 1).transformDirection(ground.matrixWorld);
    expect(normal.y).toBeCloseTo(1);
  });

  it('rests every solid on the ground', () => {
    for (const mesh of meshesOf(buildTestScene())) {
      mesh.geometry.computeBoundingBox();
      mesh.updateMatrixWorld();
      const box = mesh.geometry.boundingBox?.clone().applyMatrix4(mesh.matrixWorld);
      expect(box?.min.y, mesh.name).toBeCloseTo(0);
    }
  });

  it('places the north marker towards -Z (ADR-0003)', () => {
    expect(meshNamed(buildTestScene(), 'north-marker').position.z).toBeLessThan(0);
  });

  it('frees every geometry and material once and detaches from its parent', () => {
    const scene = buildTestScene();
    const parent = new Scene().add(scene.root);
    const disposed = vi.fn();
    for (const mesh of meshesOf(scene)) {
      mesh.geometry.addEventListener('dispose', disposed);
      (mesh.material as Material).addEventListener('dispose', disposed);
    }

    scene.dispose();

    expect(disposed).toHaveBeenCalledTimes(meshesOf(scene).length * 2);
    expect(parent.children).not.toContain(scene.root);
  });
});

describe('testScene subsystem', () => {
  function context(invalidate = vi.fn()): EngineContext {
    return { scene: new Scene(), camera: new PerspectiveCamera(), invalidate };
  }

  it('adds the scene and the sky, and requests a frame', async () => {
    const invalidate = vi.fn();
    const ctx = context(invalidate);
    const subsystem = testScene()(ctx);

    await subsystem.init?.();

    expect(ctx.scene.getObjectByName('test-scene')).toBeDefined();
    expect(ctx.scene.background).toBeInstanceOf(Color);
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('removes everything on dispose, also when called twice or before init', async () => {
    const ctx = context();
    const subsystem = testScene()(ctx);
    subsystem.dispose();

    await subsystem.init?.();
    subsystem.dispose();
    subsystem.dispose();

    expect(ctx.scene.children).toHaveLength(0);
    expect(ctx.scene.background).toBeNull();
  });
});

describe('test scene camera setup', () => {
  it('has coherent constraints', () => {
    expect(() => {
      assertValidConstraints(TEST_SCENE_CAMERA.constraints);
    }).not.toThrow();
  });

  it.each(Object.entries(TEST_SCENE_BOOKMARKS))(
    'keeps the %s bookmark within the constraints',
    (_name, view) => {
      const { minDistance, maxDistance, maxPolarAngleDeg, bounds } = TEST_SCENE_CAMERA.constraints;
      const position = new Vector3(...view.position);
      const target = new Vector3(...view.target);
      const offset = position.clone().sub(target);
      const polarDeg = (Math.acos(offset.y / offset.length()) * 180) / Math.PI;

      expect(offset.length()).toBeGreaterThanOrEqual(minDistance);
      expect(offset.length()).toBeLessThanOrEqual(maxDistance);
      expect(polarDeg).toBeLessThanOrEqual(maxPolarAngleDeg);
      expect(target.distanceTo(new Vector3(...bounds.center))).toBeLessThanOrEqual(bounds.radius);
    },
  );

  it('frames the north marker from the south in the north bookmark', () => {
    const marker = meshNamed(buildTestScene(), 'north-marker');
    expect(TEST_SCENE_BOOKMARKS.north.target[2]).toBe(marker.position.z);
    expect(TEST_SCENE_BOOKMARKS.north.position[2]).toBeGreaterThan(marker.position.z);
  });
});
