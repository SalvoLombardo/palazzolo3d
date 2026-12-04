import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';

import { FakeRenderer } from '../rendering/renderingFakes.fixture.ts';
import { createGltfLoader, gltfModelLoader, instantiateModel, type GltfSource } from './gltf.ts';

function modelScene(): { scene: Group; geometry: BoxGeometry } {
  const geometry = new BoxGeometry();
  const scene = new Group();
  scene.add(new Mesh(geometry, new MeshStandardMaterial()));
  return { scene, geometry };
}

function source(scenes: Group[]): GltfSource {
  return {
    loadAsync: () => Promise.resolve({ scene: scenes[0] ?? new Group(), scenes }),
  };
}

describe('instantiateModel', () => {
  it('copies the nodes but shares geometry and materials with the cached template', () => {
    const { scene } = modelScene();
    const copy = instantiateModel({ url: 'a.glb', template: scene });
    const [original] = scene.children;
    const [cloned] = copy.children;
    if (!(original instanceof Mesh) || !(cloned instanceof Mesh))
      throw new Error('Expected meshes');

    expect(copy).not.toBe(scene);
    expect(cloned).not.toBe(original);
    expect(cloned.geometry).toBe(original.geometry);
    expect(cloned.material).toBe(original.material);
  });
});

describe('gltfModelLoader', () => {
  it('returns the single scene of the file as the template', async () => {
    const { scene } = modelScene();
    const asset = await gltfModelLoader(source([scene]), vi.fn()).load('pillar.glb');
    expect(asset).toEqual({ url: 'pillar.glb', template: scene });
  });

  it('rejects files with more than one scene, freeing all of them', async () => {
    const first = modelScene();
    const second = modelScene();
    const disposed = vi.fn();
    first.geometry.addEventListener('dispose', disposed);
    second.geometry.addEventListener('dispose', disposed);

    await expect(
      gltfModelLoader(source([first.scene, second.scene]), vi.fn()).load('two.glb'),
    ).rejects.toThrow('two.glb: expected exactly one scene, found 2');
    expect(disposed).toHaveBeenCalledTimes(2);
  });

  it('frees the GPU resources of the template and disposes the decoders on dispose', async () => {
    const { scene, geometry } = modelScene();
    const onDispose = vi.fn();
    const loader = gltfModelLoader(source([scene]), onDispose);
    const disposed = vi.fn();
    geometry.addEventListener('dispose', disposed);

    loader.free(await loader.load('pillar.glb'));
    expect(disposed).toHaveBeenCalledOnce();

    loader.dispose();
    expect(onDispose).toHaveBeenCalledOnce();
  });
});

describe('createGltfLoader', () => {
  it('requires a real WebGLRenderer (KTX2 support detection)', () => {
    expect(() => createGltfLoader(new FakeRenderer())).toThrow('requires a WebGLRenderer');
  });
});
