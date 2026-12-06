import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Scene,
  type Material,
  type Object3D,
} from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { ModelAsset } from '../assets/gltf.ts';
import { DRAPED_POLYGON_OFFSET, placeDraped, placeSolid } from './modelLayers.ts';

/** Un "GLB" quantizzato finto: il nodo porta scala e traslazione, come quelli della pipeline. */
function quantizedAsset(): { asset: ModelAsset; material: MeshStandardMaterial } {
  const material = new MeshStandardMaterial({ vertexColors: true });
  const mesh = new Mesh(new BoxGeometry(), material);
  mesh.position.set(-120, 2, -100);
  mesh.scale.setScalar(0.01);
  return { asset: { url: 'layer.glb', template: new Group().add(mesh) }, material };
}

const firstMesh = (layer: { object: Object3D }) =>
  layer.object.children[0] as Mesh<BoxGeometry, Material>;

describe('placeSolid', () => {
  it('places a copy of the whole model, keeping the scale of the quantized node', () => {
    const { asset, material } = quantizedAsset();
    const layer = placeSolid(asset, 'buildings');

    expect(layer.object.name).toBe('buildings');
    expect(layer.object).not.toBe(asset.template);
    const mesh = firstMesh(layer);
    expect(mesh.scale.toArray()).toEqual([0.01, 0.01, 0.01]);
    expect(mesh.position.toArray()).toEqual([-120, 2, -100]);
    expect(mesh.material).toBe(material); // condiviso con la cache
  });

  it('leaves the scene on dispose, once', () => {
    const scene = new Scene();
    const layer = placeSolid(quantizedAsset().asset, 'buildings');
    scene.add(layer.object);
    layer.dispose();
    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

describe('placeDraped', () => {
  it('draws with its own copy of the material, moved towards the camera', () => {
    const { asset, material } = quantizedAsset();
    const layer = placeDraped(asset, 'roads');

    const copy = firstMesh(layer).material;
    expect(copy).not.toBe(material);
    expect(copy.polygonOffset).toBe(true);
    expect(copy.polygonOffsetFactor).toBe(DRAPED_POLYGON_OFFSET.factor);
    expect(copy.polygonOffsetUnits).toBe(DRAPED_POLYGON_OFFSET.units);
    // La copia conserva il resto: qui i colori per vertice delle strade.
    expect(copy).toBeInstanceOf(MeshStandardMaterial);
    expect(copy.vertexColors).toBe(true);
    // Il materiale della cache resta com'era.
    expect(material.polygonOffset).toBe(false);
  });

  it('frees only its own material copies on dispose', () => {
    const { asset, material } = quantizedAsset();
    const cacheDisposed = vi.fn();
    material.addEventListener('dispose', cacheDisposed);
    const scene = new Scene();
    const layer = placeDraped(asset, 'roads');
    scene.add(layer.object);
    const copyDisposed = vi.fn();
    firstMesh(layer).material.addEventListener('dispose', copyDisposed);

    layer.dispose();
    layer.dispose();

    expect(scene.children).toHaveLength(0);
    expect(copyDisposed).toHaveBeenCalledOnce();
    expect(cacheDisposed).not.toHaveBeenCalled();
  });

  it('handles meshes with several materials', () => {
    const materials: Material[] = [new MeshStandardMaterial(), new MeshStandardMaterial()];
    const asset: ModelAsset = {
      url: 'multi.glb',
      template: new Group().add(new Mesh(new BoxGeometry(), materials)),
    };
    const layer = placeDraped(asset, 'roads');
    const copies = (layer.object.children[0] as Mesh<BoxGeometry, Material[]>).material;
    expect(copies).toHaveLength(2);
    expect(copies.every((copy) => copy.polygonOffset && !materials.includes(copy))).toBe(true);
  });
});
