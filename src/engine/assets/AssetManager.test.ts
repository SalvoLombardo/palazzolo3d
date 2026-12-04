import { describe, expect, it } from 'vitest';

import { AssetManager } from './AssetManager.ts';
import { FakeAssetLoader } from './assetFakes.fixture.ts';

function setup() {
  const loader = new FakeAssetLoader();
  let created = 0;
  const manager = new AssetManager(() => {
    created += 1;
    return loader;
  });
  return { loader, manager, loadersCreated: () => created };
}

describe('AssetManager', () => {
  it('creates the loader lazily, on the first request', async () => {
    const { loader, manager, loadersCreated } = setup();
    expect(loadersCreated()).toBe(0);
    const pending = manager.acquire('a.glb');
    expect(loadersCreated()).toBe(1);
    loader.resolve('a.glb');
    await pending;
  });

  it('shares one download between concurrent requests for the same URL', async () => {
    const { loader, manager } = setup();
    const first = manager.acquire('a.glb');
    const second = manager.acquire('a.glb');
    expect(loader.loads).toEqual(['a.glb']);
    expect(manager.refCount('a.glb')).toBe(2);

    loader.resolve('a.glb');
    const [a, b] = await Promise.all([first, second]);
    expect(a.asset).toBe(b.asset);

    // Anche una richiesta successiva riusa l'asset già in memoria.
    const third = await manager.acquire('a.glb');
    expect(third.asset).toBe(a.asset);
    expect(loader.loads).toEqual(['a.glb']);
    expect(manager.refCount('a.glb')).toBe(3);
  });

  it('frees the asset only when the last handle is released, and synchronously', async () => {
    const { loader, manager } = setup();
    loader.autoResolve = true;
    const a = await manager.acquire('a.glb');
    const b = await manager.acquire('a.glb');

    a.release();
    expect(loader.freed).toEqual([]);
    expect(manager.refCount('a.glb')).toBe(1);

    b.release();
    expect(loader.freed).toEqual([a.asset]);
    expect(manager.size).toBe(0);
  });

  it('ignores a second release of the same handle', async () => {
    const { loader, manager } = setup();
    loader.autoResolve = true;
    const a = await manager.acquire('a.glb');
    const b = await manager.acquire('a.glb');
    a.release();
    a.release();
    expect(manager.refCount('a.glb')).toBe(1);
    expect(loader.freed).toEqual([]);
    b.release();
    expect(loader.freed).toHaveLength(1);
  });

  it('downloads again after the asset has been freed', async () => {
    const { loader, manager } = setup();
    loader.autoResolve = true;
    (await manager.acquire('a.glb')).release();
    const again = await manager.acquire('a.glb');
    expect(loader.loads).toEqual(['a.glb', 'a.glb']);
    expect(loader.freed).not.toContain(again.asset);
  });

  it('keeps different URLs independent', async () => {
    const { loader, manager } = setup();
    loader.autoResolve = true;
    const a = await manager.acquire('a.glb');
    const b = await manager.acquire('b.glb');
    a.release();
    expect(loader.freed).toEqual([a.asset]);
    expect(manager.refCount('b.glb')).toBe(1);
    expect(b.asset.url).toBe('b.glb');
  });

  it('rejects every waiter on a failed load and retries on the next request', async () => {
    const { loader, manager } = setup();
    const first = manager.acquire('broken.glb');
    const second = manager.acquire('broken.glb');
    loader.reject('broken.glb', new Error('404'));
    await expect(first).rejects.toThrow('404');
    await expect(second).rejects.toThrow('404');
    expect(manager.size).toBe(0);

    const retry = manager.acquire('broken.glb');
    expect(loader.loads).toEqual(['broken.glb', 'broken.glb']);
    loader.resolve('broken.glb');
    await expect(retry).resolves.toMatchObject({ asset: { url: 'broken.glb' } });
  });

  it('dispose frees loaded assets, the loader, and makes acquire fail', async () => {
    const { loader, manager } = setup();
    loader.autoResolve = true;
    const a = await manager.acquire('a.glb');

    manager.dispose();
    expect(loader.freed).toEqual([a.asset]);
    expect(loader.disposed).toBe(1);
    expect(manager.size).toBe(0);
    await expect(manager.acquire('a.glb')).rejects.toThrow(/after dispose/);

    // Chi restituisce l'handle dopo la chiusura non provoca una seconda liberazione.
    a.release();
    manager.dispose();
    expect(loader.freed).toHaveLength(1);
    expect(loader.disposed).toBe(1);
  });

  it('dispose during a load rejects the waiters at once and frees the late result', async () => {
    const { loader, manager } = setup();
    const pending = manager.acquire('slow.glb');

    manager.dispose();
    await expect(pending).rejects.toThrow(/disposed while loading/);
    expect(loader.freed).toEqual([]);

    const asset = loader.resolve('slow.glb');
    await Promise.resolve();
    expect(loader.freed).toEqual([asset]);
  });

  it('dispose during a load that then fails does not leak an unhandled rejection', async () => {
    const { loader, manager } = setup();
    const pending = manager.acquire('slow.glb');
    manager.dispose();
    await expect(pending).rejects.toThrow(/disposed/);
    loader.reject('slow.glb', new Error('network'));
    await Promise.resolve();
    expect(loader.freed).toEqual([]);
  });

  it('dispose without any request does not create a loader', () => {
    const { manager, loadersCreated } = setup();
    manager.dispose();
    expect(loadersCreated()).toBe(0);
  });
});
