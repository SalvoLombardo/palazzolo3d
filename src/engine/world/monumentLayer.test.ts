import { Group, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { modelYaw } from '../geo/coordinates.ts';
import { GroundHeight } from './groundHeight.ts';
import {
  FOUNDATION_MARGIN_M,
  localToScene,
  lowestGroundUnder,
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

/** La mesh del monumento e il suo materiale, controllandone il tipo. */
function meshOf(object: Object3D): { mesh: Mesh; material: MeshStandardMaterial } {
  if (!(object instanceof Mesh)) throw new Error('The monument is not a mesh');
  const mesh = object as Mesh;
  const { material } = mesh;
  if (!(material instanceof MeshStandardMaterial)) throw new Error('Unexpected material');
  return { mesh, material };
}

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

describe('placeMonument', () => {
  it('puts the facade base on the ground at the anchor, turned to the heading', () => {
    const placed = placeMonument(
      CHURCH,
      plane(() => 7),
    );
    const { mesh, material } = meshOf(placed.object);

    expect(mesh.name).toBe('monument-chiesa-madre');
    expect(mesh.position.toArray()).toEqual([100, 7, -50]);
    expect(mesh.rotation.y).toBeCloseTo(modelYaw(90));
    // Il monumento non si muove: la matrice è già calcolata e non si ricalcola a ogni frame.
    expect(mesh.matrixAutoUpdate).toBe(false);
    expect(mesh.matrix.elements[13]).toBe(7);
    // Terreno piano: solo il margine di fondazione.
    expect(mesh.geometry.boundingBox?.min.y).toBeCloseTo(-FOUNDATION_MARGIN_M);
    expect(material.roughness).toBeGreaterThan(0.5);
  });

  it('lengthens the foundation down to the lowest ground under the church', () => {
    // Quota 10 all'ancoraggio (x = 100), 6 al fondo (x = 60): 4 m di dislivello.
    const placed = placeMonument(
      CHURCH,
      plane((x) => 0.1 * x),
    );
    const { mesh } = meshOf(placed.object);
    expect(mesh.position.y).toBeCloseTo(10);
    expect(mesh.geometry.boundingBox?.min.y).toBeCloseTo(-4 - FOUNDATION_MARGIN_M);
  });

  it('keeps only the margin where the ground rises behind the facade', () => {
    const placed = placeMonument(
      CHURCH,
      plane((x) => -0.1 * x),
    );
    expect(meshOf(placed.object).mesh.geometry.boundingBox?.min.y).toBeCloseTo(
      -FOUNDATION_MARGIN_M,
    );
  });

  it('falls back to height 0 when there is no ground at the anchor', () => {
    const placed = placeMonument(CHURCH, new GroundHeight());
    expect(placed.object.position.y).toBe(0);
  });

  it('owns its geometry and material: dispose frees them once and removes the mesh', () => {
    const placed = placeMonument(
      CHURCH,
      plane(() => 0),
    );
    const parent = new Group().add(placed.object);
    const { mesh, material } = meshOf(placed.object);
    const freed: string[] = [];
    mesh.geometry.addEventListener('dispose', () => freed.push('geometry'));
    material.addEventListener('dispose', () => freed.push('material'));

    placed.dispose();
    placed.dispose();

    expect(parent.children).toEqual([]);
    expect(freed).toEqual(['geometry', 'material']);
  });
});
