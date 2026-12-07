import {
  BoxGeometry,
  Group,
  Light,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type Material,
} from 'three';
import { describe, expect, it, vi } from 'vitest';

import { AssetManager, type AssetLoader } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import type { EngineContext } from '../core/Engine.ts';
import { GroundHeight } from './groundHeight.ts';
import { PoiMarkers } from '../poi/PoiMarkers.ts';
import { describeMonuments } from './monumentLayer.ts';
import { assertValidConstraints } from '../camera/cameraView.ts';
import {
  buildTestScene,
  TEST_SCENE_BOOKMARKS,
  TEST_SCENE_CAMERA,
  testScene,
  type TestScene,
  TEST_SCENE_MONUMENTS,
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
  it('contains a ground and a few solids, and leaves the lights to the environment', () => {
    const scene = buildTestScene();
    const names = meshesOf(scene).map((mesh) => mesh.name);

    expect(names).toEqual(['ground', 'block', 'column', 'dome', 'north-marker']);
    expect(scene.root.children.some((child) => child instanceof Light)).toBe(false);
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
  /** Un modello finto in cache: un solo mesh con geometria e materiale propri. */
  function fakeModels() {
    const freed: string[] = [];
    const geometry = new BoxGeometry();
    const geometryDisposed = vi.fn();
    geometry.addEventListener('dispose', geometryDisposed);
    let finish: () => void = () => undefined;
    const loader: AssetLoader<ModelAsset> = {
      load: (url) =>
        new Promise((resolve) => {
          finish = () => {
            const template = new Group();
            const mesh = new Mesh(geometry, new MeshStandardMaterial());
            mesh.name = 'model-mesh';
            template.add(mesh);
            resolve({ url, template });
          };
        }),
      free: (asset) => {
        freed.push(asset.url);
      },
      dispose: () => undefined,
    };
    return {
      assets: new AssetManager(() => loader),
      freed,
      geometryDisposed,
      finish: () => {
        finish();
      },
    };
  }

  function context(invalidate = vi.fn(), assets = fakeModels().assets): EngineContext {
    return {
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      assets,
      ground: new GroundHeight(),
      pois: new PoiMarkers(),
      invalidate,
    };
  }

  it('adds the scene and requests a frame', async () => {
    const invalidate = vi.fn();
    const ctx = context(invalidate);
    const subsystem = testScene()(ctx);

    await subsystem.init?.();

    expect(ctx.scene.getObjectByName('test-scene')).toBeDefined();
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
  });

  const [PILLAR, CHAPEL] = TEST_SCENE_MONUMENTS;
  const MONUMENTS = [{ ...PILLAR, modelUrl: 'pillar.glb' }, CHAPEL];

  it('swaps the model of a monument in before declaring itself ready (M4.4)', async () => {
    const models = fakeModels();
    const invalidate = vi.fn();
    const ctx = context(invalidate, models.assets);
    let ready = false;
    const init = Promise.resolve(testScene({ monuments: MONUMENTS })(ctx).init?.()).then(() => {
      ready = true;
    });

    await vi.waitFor(() => {
      expect(models.assets.size).toBe(1);
    });
    expect(ready).toBe(false);
    expect(describeMonuments(ctx.scene)).toEqual([
      { id: 'test-chapel', showing: 'placeholder' },
      { id: 'test-pillar', showing: 'placeholder' },
    ]);
    models.finish();
    await init;

    // Il pilastro al posto del suo segnaposto, a terra; la cappella senza modello resta così.
    expect(describeMonuments(ctx.scene)).toEqual([
      { id: 'test-chapel', showing: 'placeholder' },
      { id: 'test-pillar', showing: 'model' },
    ]);
    expect(ctx.scene.getObjectByName('monument-test-pillar')?.position.toArray()).toEqual([
      -4, 0, 16,
    ]);
    expect(models.assets.refCount('pillar.glb')).toBe(1);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it('on dispose releases the model to the cache instead of destroying shared resources', async () => {
    const models = fakeModels();
    const ctx = context(vi.fn(), models.assets);
    const subsystem = testScene({ monuments: MONUMENTS })(ctx);
    const init = subsystem.init?.();
    await vi.waitFor(() => {
      expect(models.assets.size).toBe(1);
    });
    models.finish();
    await init;

    subsystem.dispose();

    expect(models.freed).toEqual(['pillar.glb']);
    // La geometria del modello appartiene alla cache: la scena non la libera da sé.
    expect(models.geometryDisposed).not.toHaveBeenCalled();
    expect(ctx.scene.children).toHaveLength(0);
  });

  it('releases a model that arrives after dispose', async () => {
    const models = fakeModels();
    const ctx = context(vi.fn(), models.assets);
    const subsystem = testScene({ monuments: MONUMENTS })(ctx);
    const init = subsystem.init?.();
    await vi.waitFor(() => {
      expect(models.assets.size).toBe(1);
    });

    subsystem.dispose();
    models.finish();
    await init;

    expect(models.freed).toEqual(['pillar.glb']);
    expect(ctx.scene.getObjectByName('model-mesh')).toBeUndefined();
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
