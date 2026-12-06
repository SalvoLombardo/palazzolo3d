import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';

import { AssetManager, type AssetLoader } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import type { EngineContext } from '../core/Engine.ts';
import { GroundHeight } from './groundHeight.ts';
import { terrainLayer } from './terrainLayer.ts';

const TILES = [
  { id: 'piazza', url: 'terrain/piazza.glb' },
  { id: 'corso', url: 'terrain/corso.glb' },
];

/** Loader finto: ogni GLB è un gruppo con una mesh; il test decide quando arriva. */
function fakeTerrain() {
  const pending = new Map<string, PromiseWithResolvers<ModelAsset>>();
  const freed: string[] = [];
  const geometryDisposed = vi.fn();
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
  const finish = (url: string): void => {
    const geometry = new BoxGeometry();
    geometry.addEventListener('dispose', geometryDisposed);
    const template = new Group().add(new Mesh(geometry, new MeshStandardMaterial()));
    pending.get(url)?.resolve({ url, template });
  };
  const fail = (url: string): void => {
    pending.get(url)?.reject(new Error(`404 ${url}`));
  };
  return { assets: new AssetManager(() => loader), freed, geometryDisposed, finish, fail };
}

function context(assets: AssetManager<ModelAsset>, invalidate = vi.fn()): EngineContext {
  return {
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    assets,
    ground: new GroundHeight(),
    invalidate,
  };
}

/** Avvia il layer e attende che abbia chiesto tutti i file. */
async function start(terrain: ReturnType<typeof fakeTerrain>, ctx: EngineContext) {
  const subsystem = terrainLayer({ tiles: TILES })(ctx);
  const init = subsystem.init?.();
  await vi.waitFor(() => {
    expect(terrain.assets.size).toBe(TILES.length);
  });
  return { subsystem, init };
}

describe('terrainLayer', () => {
  it('places a copy of every tile, named after its zone, before declaring itself ready', async () => {
    const terrain = fakeTerrain();
    const invalidate = vi.fn();
    const ctx = context(terrain.assets, invalidate);
    const { init } = await start(terrain, ctx);

    expect(ctx.scene.getObjectByName('terrain-piazza')).toBeUndefined();
    for (const tile of TILES) terrain.finish(tile.url);
    await init;

    const root = ctx.scene.getObjectByName('terrain');
    expect(root?.children.map((child) => child.name)).toEqual(['terrain-piazza', 'terrain-corso']);
    // Nessuna trasformazione: i GLB sono già in coordinate di scena (ADR-0003, ADR-0011).
    for (const child of root?.children ?? []) expect(child.position.toArray()).toEqual([0, 0, 0]);
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('on dispose releases the tiles to the cache instead of destroying shared geometry', async () => {
    const terrain = fakeTerrain();
    const ctx = context(terrain.assets);
    const { subsystem, init } = await start(terrain, ctx);
    for (const tile of TILES) terrain.finish(tile.url);
    await init;

    subsystem.dispose();
    subsystem.dispose();

    expect(terrain.freed.sort()).toEqual(['terrain/corso.glb', 'terrain/piazza.glb']);
    expect(terrain.geometryDisposed).not.toHaveBeenCalled();
    expect(ctx.scene.children).toHaveLength(0);
  });

  it('releases the tiles that arrive after dispose', async () => {
    const terrain = fakeTerrain();
    const ctx = context(terrain.assets);
    const { subsystem, init } = await start(terrain, ctx);

    subsystem.dispose();
    for (const tile of TILES) terrain.finish(tile.url);
    await init;

    expect(terrain.freed).toHaveLength(TILES.length);
    expect(ctx.scene.getObjectByName('terrain-piazza')).toBeUndefined();
  });

  it('fails if a tile cannot be loaded, releasing the ones that arrived', async () => {
    const terrain = fakeTerrain();
    const ctx = context(terrain.assets);
    const { init } = await start(terrain, ctx);

    terrain.finish('terrain/piazza.glb');
    terrain.fail('terrain/corso.glb');

    await expect(init).rejects.toThrow('404 terrain/corso.glb');
    expect(terrain.freed).toEqual(['terrain/piazza.glb']);
    expect(terrain.assets.size).toBe(0);
  });

  it('does nothing if disposed before init', async () => {
    const terrain = fakeTerrain();
    const ctx = context(terrain.assets);
    const subsystem = terrainLayer({ tiles: TILES })(ctx);
    subsystem.dispose();

    await subsystem.init?.();

    expect(terrain.assets.size).toBe(0);
    expect(ctx.scene.children).toHaveLength(0);
  });

  it('gives the surface triangles to the ground height and takes them back on dispose', async () => {
    const terrain = fakeTerrain();
    const ctx = context(terrain.assets);
    const { subsystem, init } = await start(terrain, ctx);
    for (const tile of TILES) terrain.finish(tile.url);
    await init;

    // Il cubo finto (1 m, centrato nell'origine): la sua faccia più alta è a y = 0,5.
    expect(ctx.ground.size).toBe(TILES.length);
    expect(ctx.ground.heightAt(0.1, 0.2)).toBeCloseTo(0.5);

    subsystem.dispose();
    expect(ctx.ground.size).toBe(0);
    expect(ctx.ground.heightAt(0.1, 0.2)).toBeUndefined();
  });
});
