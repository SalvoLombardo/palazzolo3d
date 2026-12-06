import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { ModelAsset } from '../assets/gltf.ts';
import { GroundHeight } from './groundHeight.ts';
import { placeTerrain } from './terrainLayer.ts';

/** Un "GLB" finto: un gruppo con un cubo di 1 m centrato nell'origine. */
function boxAsset(): { asset: ModelAsset; geometryDisposed: () => void } {
  const geometryDisposed = vi.fn();
  const geometry = new BoxGeometry();
  geometry.addEventListener('dispose', geometryDisposed);
  return {
    asset: { url: 'box.glb', template: new Group().add(new Mesh(geometry)) },
    geometryDisposed,
  };
}

describe('placeTerrain', () => {
  it('places a copy of the model without moving it', () => {
    const { asset } = boxAsset();
    const layer = placeTerrain(asset, new GroundHeight());

    expect(layer.object.name).toBe('terrain');
    expect(layer.object).not.toBe(asset.template);
    // Nessuna trasformazione: i GLB sono già in coordinate di scena (ADR-0003, ADR-0011).
    expect(layer.object.position.toArray()).toEqual([0, 0, 0]);
  });

  it('gives the surface to the ground height and takes it back on dispose', () => {
    const { asset, geometryDisposed } = boxAsset();
    const ground = new GroundHeight();
    const scene = new Scene();
    const layer = placeTerrain(asset, ground);
    scene.add(layer.object);

    // Il cubo finto: la sua faccia più alta è a y = 0,5.
    expect(ground.size).toBe(1);
    expect(ground.heightAt(0.1, 0.2)).toBeCloseTo(0.5);

    layer.dispose();
    layer.dispose();
    expect(ground.size).toBe(0);
    expect(scene.children).toHaveLength(0);
    // La geometria è della cache: il layer non la distrugge.
    expect(geometryDisposed).not.toHaveBeenCalled();
  });

  it('keeps the skirts out, using the surface triangle count of the pipeline', () => {
    // Due triangoli: un quadrato orizzontale a y = 3 (la "superficie")…
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute([0, 3, 0, 10, 3, 0, 0, 3, 10, 0, 9, 0, 10, 9, 0, 0, 9, 10], 3),
    );
    // …e un secondo triangolo identico a y = 9, che fingiamo sia una gonna.
    geometry.setIndex([0, 2, 1, 3, 5, 4]);
    const mesh = new Mesh(geometry);
    mesh.userData = { surfaceTriangles: 1 };
    const ground = new GroundHeight();

    placeTerrain({ url: 'tin.glb', template: new Group().add(mesh) }, ground);

    expect(ground.heightAt(2, 2)).toBeCloseTo(3);
  });

  it('ignores meshes without an index, which the pipeline never writes', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
    const ground = new GroundHeight();

    placeTerrain({ url: 'soup.glb', template: new Group().add(new Mesh(geometry)) }, ground);

    expect(ground.size).toBe(0);
  });
});
