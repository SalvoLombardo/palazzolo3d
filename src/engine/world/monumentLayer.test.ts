import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';

import { AssetManager, type AssetLoader } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import { modelYaw } from '../geo/coordinates.ts';
import { GroundHeight } from './groundHeight.ts';
import {
  FOUNDATION_MARGIN_M,
  localToScene,
  lowestGroundUnder,
  describeMonuments,
  placeMonument,
  type WorldMonument,
} from './monumentLayer.ts';

/** Un terreno piano o inclinato, da −500 a 500 m: quota `height(x, z)` ai quattro angoli. */
function plane(height: (x: number, z: number) => number): GroundHeight {
  const ground = new GroundHeight();
  const corners = [
    [-500, -500],
    [500, -500],
    [500, 500],
    [-500, 500],
  ] as const;
  ground.add('plane', {
    positions: corners.flatMap(([x, z]) => [x, height(x, z), z]),
    indices: [0, 2, 1, 0, 3, 2],
    triangleCount: 2,
  });
  return ground;
}

/** Una chiesa di 20 × 40 m con la facciata verso est, ancorata in (100, −50). */
const CHURCH: WorldMonument = {
  id: 'chiesa-madre',
  anchor: [100, -50],
  headingDeg: 90,
  placeholder: { kind: 'church-baroque', width: 20, depth: 40, facadeHeight: 24, orders: 2 },
};

describe('localToScene', () => {
  it('does what Three.js does with rotation.y and position', () => {
    const object = new Object3D();
    object.position.set(12, 0, -7);
    for (const heading of [0, 37, 90, 155.6, 270]) {
      object.rotation.y = modelYaw(heading);
      object.updateMatrixWorld(true);
      const expected = object.localToWorld(new Vector3(3, 0, 25));
      const [x, z] = localToScene([3, 25], [12, -7], modelYaw(heading));
      expect(x).toBeCloseTo(expected.x);
      expect(z).toBeCloseTo(expected.z);
    }
  });

  it('turns a facade with heading 90 (east) so that the church extends to the west', () => {
    // Il fondo della chiesa è 40 m dietro la facciata: z locale −40.
    const [x, z] = localToScene([0, -40], [100, -50], modelYaw(90));
    expect(x).toBeCloseTo(60);
    expect(z).toBeCloseTo(-50);
  });
});

describe('lowestGroundUnder', () => {
  it('samples the footprint, edges included, and ignores points without ground', () => {
    const footprint = { minX: -10, maxX: 10, minZ: -40, maxZ: 0 };
    // Il terreno scende verso ovest: il punto più basso è il fondo della chiesa, in x = 60.
    const ground = plane((x) => 0.1 * x);
    expect(lowestGroundUnder(ground, footprint, [100, -50], modelYaw(90))).toBeCloseTo(6);
    expect(lowestGroundUnder(new GroundHeight(), footprint, [0, 0], 0)).toBeUndefined();
  });
});

/**
 * Servizi finti: la cache dei modelli ha un loader che consegna un cubo quando il test lo
 * decide (o fallisce), e conta i file restituiti.
 */
function services(ground: GroundHeight = plane(() => 0)) {
  const pending = new Map<string, PromiseWithResolvers<ModelAsset>>();
  const freed: string[] = [];
  const loader: AssetLoader<ModelAsset> = {
    load: (url) => {
      const deferred = Promise.withResolvers<ModelAsset>();
      pending.set(url, deferred);
      return deferred.promise;
    },
    free: (asset) => {
      freed.push(asset.url);
    },
    dispose: () => undefined,
  };
  const invalidate = vi.fn();
  const assets = new AssetManager(() => loader);
  return {
    services: { ground, assets, invalidate },
    assets,
    invalidate,
    freed,
    arrive: (url: string) => {
      const template = new Group().add(new Mesh(new BoxGeometry(3, 5, 3)));
      pending.get(url)?.resolve({ url, template });
    },
    fail: (url: string) => pending.get(url)?.reject(new Error(`404 ${url}`)),
  };
}

/** Il segnaposto del monumento (figlio `placeholder`) e il suo materiale. */
function placeholderOf(object: Object3D): { mesh: Mesh; material: MeshStandardMaterial } {
  const child = object.getObjectByName('placeholder');
  if (!(child instanceof Mesh)) throw new Error('The monument has no placeholder mesh');
  const mesh = child as Mesh;
  const { material } = mesh;
  if (!(material instanceof MeshStandardMaterial)) throw new Error('Unexpected material');
  return { mesh, material };
}

describe('placeMonument', () => {
  it('puts the facade base on the ground at the anchor, turned to the heading', async () => {
    const placed = placeMonument(CHURCH, services(plane(() => 7)).services);
    const node = placed.object;
    const { mesh, material } = placeholderOf(node);

    expect(node.name).toBe('monument-chiesa-madre');
    expect(node.position.toArray()).toEqual([100, 7, -50]);
    expect(node.rotation.y).toBeCloseTo(modelYaw(90));
    // Il monumento non si muove: la matrice è già calcolata e non si ricalcola a ogni frame.
    expect(node.matrixAutoUpdate).toBe(false);
    expect(node.matrix.elements[13]).toBe(7);
    // Il segnaposto non ha trasformazioni proprie: usa lo spazio locale del monumento.
    expect(mesh.position.toArray()).toEqual([0, 0, 0]);
    // Terreno piano: solo il margine di fondazione.
    expect(mesh.geometry.boundingBox?.min.y).toBeCloseTo(-FOUNDATION_MARGIN_M);
    expect(material.roughness).toBeGreaterThan(0.5);
    // Senza modello è già definitivo.
    await expect(placed.settled).resolves.toEqual({ status: 'none' });
  });

  it('lengthens the foundation down to the lowest ground under the church', () => {
    // Quota 10 all'ancoraggio (x = 100), 6 al fondo (x = 60): 4 m di dislivello.
    const placed = placeMonument(CHURCH, services(plane((x) => 0.1 * x)).services);
    expect(placed.object.position.y).toBeCloseTo(10);
    expect(placeholderOf(placed.object).mesh.geometry.boundingBox?.min.y).toBeCloseTo(
      -4 - FOUNDATION_MARGIN_M,
    );
  });

  it('keeps only the margin where the ground rises behind the facade', () => {
    const placed = placeMonument(CHURCH, services(plane((x) => -0.1 * x)).services);
    expect(placeholderOf(placed.object).mesh.geometry.boundingBox?.min.y).toBeCloseTo(
      -FOUNDATION_MARGIN_M,
    );
  });

  it('falls back to height 0 when there is no ground at the anchor', () => {
    const placed = placeMonument(CHURCH, services(new GroundHeight()).services);
    expect(placed.object.position.y).toBe(0);
  });

  it('owns its placeholder: dispose frees geometry and material once and removes the node', () => {
    const placed = placeMonument(CHURCH, services().services);
    const parent = new Group().add(placed.object);
    const { mesh, material } = placeholderOf(placed.object);
    const freed: string[] = [];
    mesh.geometry.addEventListener('dispose', () => freed.push('geometry'));
    material.addEventListener('dispose', () => freed.push('material'));

    placed.dispose();
    placed.dispose();

    expect(parent.children).toEqual([]);
    expect(freed).toEqual(['geometry', 'material']);
  });

  describe('with a model (M4.4)', () => {
    const WITH_MODEL = { ...CHURCH, modelUrl: 'chiesa-madre.glb' };

    it('shows the placeholder, then swaps in the model and frees the placeholder', async () => {
      const world = services();
      const placed = placeMonument(WITH_MODEL, world.services);
      const { mesh } = placeholderOf(placed.object);
      let freed = false;
      mesh.geometry.addEventListener('dispose', () => {
        freed = true;
      });
      expect(describeMonuments(placed.object)).toEqual([
        { id: 'chiesa-madre', showing: 'placeholder' },
      ]);

      world.arrive('chiesa-madre.glb');
      await expect(placed.settled).resolves.toEqual({ status: 'model' });

      expect(placed.object.children.map((child) => child.name)).toEqual(['model']);
      expect(freed).toBe(true);
      expect(world.invalidate).toHaveBeenCalled();
      expect(describeMonuments(placed.object)).toEqual([{ id: 'chiesa-madre', showing: 'model' }]);
      // Il modello appartiene alla cache: al `dispose()` torna lì, non viene distrutto qui.
      placed.dispose();
      expect(world.freed).toEqual(['chiesa-madre.glb']);
      expect(world.assets.size).toBe(0);
    });

    it('keeps the placeholder when the model does not load', async () => {
      const world = services();
      const placed = placeMonument(WITH_MODEL, world.services);
      world.fail('chiesa-madre.glb');
      const outcome = await placed.settled;
      expect(outcome.status).toBe('failed');
      expect(describeMonuments(placed.object)).toEqual([
        { id: 'chiesa-madre', showing: 'placeholder' },
      ]);
    });

    it('returns the model to the cache when it arrives after the monument left the scene', async () => {
      const world = services();
      const placed = placeMonument(WITH_MODEL, world.services);
      placed.dispose();
      world.arrive('chiesa-madre.glb');
      await expect(placed.settled).resolves.toEqual({ status: 'cancelled' });
      expect(placed.object.children).toEqual([]);
      expect(world.freed).toEqual(['chiesa-madre.glb']);
    });

    it('reports a failure after leaving the scene as cancelled', async () => {
      const world = services();
      const placed = placeMonument(WITH_MODEL, world.services);
      placed.dispose();
      world.fail('chiesa-madre.glb');
      await expect(placed.settled).resolves.toEqual({ status: 'cancelled' });
    });
  });
});

describe('describeMonuments', () => {
  it('lists the monuments under a node, in alphabetical order', () => {
    const root = new Group();
    for (const id of ['san-paolo', 'san-sebastiano']) {
      root.add(placeMonument({ ...CHURCH, id }, services().services).object);
    }
    root.add(new Group());
    expect(describeMonuments(root).map((monument) => monument.id)).toEqual([
      'san-paolo',
      'san-sebastiano',
    ]);
  });
});
