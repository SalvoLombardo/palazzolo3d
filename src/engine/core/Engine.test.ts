import { Group, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { AssetLoader } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import type { CameraSetup } from '../camera/cameraView.ts';
import { asHtmlElement, FakeControlElement } from '../camera/domFakes.fixture.ts';
import { FakeRenderer, FakeSizeObserver } from '../rendering/renderingFakes.fixture.ts';
import { Engine, type EngineContext, type EngineOptions } from './Engine.ts';
import { FakeScheduler, FakeVisibility } from './frameFakes.fixture.ts';
import type { Subsystem } from './Subsystem.ts';

interface Harness {
  engine: Engine;
  canvas: HTMLCanvasElement;
  scheduler: FakeScheduler;
  visibility: FakeVisibility;
  sizes: FakeSizeObserver;
  renderer: FakeRenderer;
}

function setup(overrides: Partial<EngineOptions> = {}): Harness {
  const canvas = {} as HTMLCanvasElement;
  const scheduler = new FakeScheduler();
  const visibility = new FakeVisibility();
  const sizes = new FakeSizeObserver();
  const renderer = new FakeRenderer();
  const engine = new Engine({
    canvas,
    quality: 'medium',
    ...overrides,
    platform: {
      scheduler,
      visibility,
      observeSize: sizes.observe,
      devicePixelRatio: () => 3,
      createRenderer: () => renderer,
      ...overrides.platform,
    },
  });
  return { engine, canvas, scheduler, visibility, sizes, renderer };
}

/** Loader di modelli finto: annota le operazioni nel diario; i caricamenti li completa il test. */
function loggedModelLoader(log: string[]) {
  const pending: PromiseWithResolvers<ModelAsset>[] = [];
  const loader: AssetLoader<ModelAsset> = {
    load: (url) => {
      log.push(`load:${url}`);
      const deferred = Promise.withResolvers<ModelAsset>();
      pending.push(deferred);
      return deferred.promise;
    },
    free: (asset) => {
      log.push(`free:${asset.url}`);
    },
    dispose: () => {
      log.push('dispose:model-loader');
    },
  };
  const finish = (url: string): void => {
    pending.shift()?.resolve({ url, template: new Group() });
  };
  return { loader, finish };
}

function logged(name: string, log: string[]): Subsystem {
  return {
    name,
    init: () => {
      log.push(`init:${name}`);
    },
    dispose: () => {
      log.push(`dispose:${name}`);
    },
  };
}

describe('Engine', () => {
  it('initializes renderer and extra subsystems, emits ready and renders the first frame', async () => {
    const log: string[] = [];
    const createRenderer = vi.fn(() => new FakeRenderer());
    const { engine, canvas, scheduler } = setup({
      subsystems: [() => logged('a', log), () => logged('b', log)],
      platform: { createRenderer },
    });
    const ready = vi.fn();
    engine.events.on('ready', ready);

    await engine.init();
    scheduler.flush(0);

    expect(createRenderer).toHaveBeenCalledWith(canvas, 'medium');
    expect(log).toEqual(['init:a', 'init:b']);
    expect(ready).toHaveBeenCalledOnce();
    expect(engine.isRunning).toBe(true);
    expect(createRenderer.mock.results[0]?.value).toHaveProperty('renders', 1);
  });

  it('defaults to the medium quality tier', () => {
    // Le altre dipendenze dal browser restano quelle reali: vengono usate solo in init().
    const engine = new Engine({
      canvas: {} as HTMLCanvasElement,
      platform: { createRenderer: () => new FakeRenderer() },
    });
    expect(engine.quality).toBe('medium');
  });

  it('on resize updates renderer size, camera aspect and redraws', async () => {
    const { engine, canvas, scheduler, sizes, renderer } = setup();
    const resized = vi.fn();
    engine.events.on('resized', resized);
    await engine.init();
    scheduler.flush(0);

    sizes.resize(canvas, 390, 844);

    // DPR 3 limitato a 1,5 dal livello medio; stile del canvas non toccato.
    expect(renderer.calls).toEqual(['pixelRatio:1.5', 'size:390x844:false']);
    expect(engine.camera.aspect).toBeCloseTo(390 / 844);
    expect(engine.viewport?.width).toBe(390);
    expect(resized).toHaveBeenCalledWith(expect.objectContaining({ width: 390, height: 844 }));
    expect(scheduler.pendingCount).toBe(1);
    scheduler.flush(16);
    expect(renderer.renders).toBe(2);
  });

  it('renders again on invalidate()', async () => {
    const { engine, scheduler, renderer } = setup();
    await engine.init();
    scheduler.flush(0);

    engine.invalidate();
    scheduler.flush(16);
    expect(renderer.renders).toBe(2);
  });

  it('disposes in reverse order with the renderer last, and releases everything', async () => {
    const log: string[] = [];
    const renderer = new FakeRenderer();
    const { engine, scheduler, visibility, sizes } = setup({
      subsystems: [() => logged('a', log)],
      platform: {
        createRenderer: () => {
          log.push('init:renderer');
          return {
            info: renderer.info,
            render: () => undefined,
            setPixelRatio: () => undefined,
            setSize: () => undefined,
            dispose: () => {
              log.push('dispose:renderer');
              renderer.dispose();
            },
          };
        },
      },
    });
    const disposed = vi.fn();
    engine.events.on('disposed', disposed);
    await engine.init();

    engine.dispose();
    engine.dispose();

    expect(log).toEqual(['init:renderer', 'init:a', 'dispose:a', 'dispose:renderer']);
    expect(renderer.disposed).toBe(1);
    expect(disposed).toHaveBeenCalledOnce();
    expect(engine.events.listenerCount()).toBe(0);
    expect(scheduler.pendingCount).toBe(0);
    expect(visibility.listenerCount).toBe(0);
    expect(sizes.observedCount).toBe(0);
    expect(engine.isRunning).toBe(false);
  });

  it('does not start when disposed during init', async () => {
    let release: () => void = () => undefined;
    let reached: () => void = () => undefined;
    const slowInitStarted = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const dispose = vi.fn();
    const slow: Subsystem = {
      name: 'slow',
      init: () =>
        new Promise<void>((resolve) => {
          release = resolve;
          reached();
        }),
      dispose,
    };
    const { engine, scheduler, renderer } = setup({ subsystems: [() => slow] });
    const ready = vi.fn();
    engine.events.on('ready', ready);

    // L'utente chiude la vista mentre "slow" sta ancora caricando.
    const pending = engine.init();
    await slowInitStarted;
    engine.dispose();
    release();
    await pending;

    expect(ready).not.toHaveBeenCalled();
    expect(scheduler.requests).toBe(0);
    expect(dispose).toHaveBeenCalledOnce();
    expect(renderer.disposed).toBe(1);
  });

  it('gives extra subsystems the scene, the camera and a way to request frames', async () => {
    let received: EngineContext | undefined;
    const { engine, scheduler, renderer } = setup({
      subsystems: [
        (context) => {
          received = context;
          return { name: 'probe', dispose: () => undefined };
        },
      ],
    });
    await engine.init();
    scheduler.flush(0);

    expect(received?.scene).toBe(engine.scene);
    expect(received?.camera).toBe(engine.camera);
    received?.invalidate();
    scheduler.flush(16);
    expect(renderer.renders).toBe(2);
  });

  it('emits "rendered" after each drawn frame', async () => {
    const { engine, scheduler } = setup();
    const rendered = vi.fn();
    engine.events.on('rendered', rendered);
    await engine.init();

    expect(rendered).not.toHaveBeenCalled();
    scheduler.flush(0);
    expect(rendered).toHaveBeenCalledOnce();
  });

  it('in deterministic mode freezes time and uses a device pixel ratio of 1', async () => {
    const deltas: number[] = [];
    const { engine, canvas, scheduler, sizes, renderer } = setup({
      deterministic: true,
      subsystems: [
        () => ({
          name: 'animated',
          update: (dt) => {
            deltas.push(dt);
            return deltas.length < 3;
          },
          dispose: () => undefined,
        }),
      ],
    });
    await engine.init();

    scheduler.flush(1000);
    scheduler.flush(1016);
    scheduler.flush(1050);
    sizes.resize(canvas, 1280, 720);

    // Il DPR finto vale 3: in modalità deterministica si ignora e si usa 1.
    expect(deltas).toEqual([0, 0, 0]);
    expect(renderer.calls).toEqual(['pixelRatio:1', 'size:1280x720:false']);
  });

  describe('camera navigation', () => {
    const camera: CameraSetup = {
      view: { position: [0, 30, 40], target: [0, 0, 0] },
      constraints: {
        minDistance: 5,
        maxDistance: 200,
        maxPolarAngleDeg: 85,
        bounds: { center: [0, 0, 0], radius: 50 },
      },
    };

    function setupWithCamera(reducedMotion: boolean) {
      const element = new FakeControlElement();
      const harness = setup({
        canvas: asHtmlElement(element) as HTMLCanvasElement,
        camera,
        platform: { prefersReducedMotion: () => reducedMotion },
      });
      return { ...harness, element };
    }

    it('starts from the configured view and releases the controls on dispose', async () => {
      const { engine, element } = setupWithCamera(false);
      expect(engine.cameraView).toBeUndefined();

      await engine.init();
      expect(engine.cameraView).toEqual(camera.view);

      engine.dispose();
      expect(element.listenerCount).toBe(0);
      expect(engine.cameraView).toBeUndefined();
    });

    it('selects a POI tapped on its marker and announces it with poi:selected', async () => {
      const element = new FakeControlElement();
      // Un sottosistema che mette un marcatore sul punto guardato dalla camera: un tocco al
      // centro del canvas lo colpisce.
      const placeMarker = (context: EngineContext): Subsystem => ({
        name: 'one-poi',
        init: () => {
          context.scene.add(context.pois.create('square/fountain', new Vector3(0, 0, 0)));
        },
        dispose: () => undefined,
      });
      const { engine, scheduler, sizes } = setup({
        canvas: asHtmlElement(element) as HTMLCanvasElement,
        camera,
        subsystems: [placeMarker],
        platform: { prefersReducedMotion: () => true },
      });
      const selected = vi.fn();
      engine.events.on('poi:selected', selected);
      await engine.init();
      sizes.resize(asHtmlElement(element), 800, 600);
      scheduler.flush(0);

      element.tap(100, 100);
      expect(selected).not.toHaveBeenCalled();
      element.tap(400, 300);
      expect(selected).toHaveBeenCalledExactlyOnceWith({ id: 'square/fountain' });
      expect(engine.selectedPoi).toBe('square/fountain');
      expect(engine.poiPosition('square/fountain')).toEqual([0, 0, 0]);
      expect(engine.describePois()).toEqual([
        { id: 'square/fountain', position: [0, 0, 0], selected: true },
      ]);
      // Il bersaglio della camera appare al centro del canvas; dietro la camera, da nessuna parte.
      const [x = 0, y = 0] = engine.screenPosition([0, 0, 0]) ?? [];
      expect(x).toBeCloseTo(400);
      expect(y).toBeCloseTo(300);
      expect(engine.screenPosition([0, 60, 80])).toBeUndefined();

      // La selezione dall'interfaccia evidenzia ma non riannuncia.
      engine.selectPoi(undefined);
      expect(engine.selectedPoi).toBeUndefined();
      expect(selected).toHaveBeenCalledTimes(1);

      engine.dispose();
      expect(element.listenerCount).toBe(0);
      element.tap(400, 300);
      expect(selected).toHaveBeenCalledTimes(1);
    });

    it('animates goTo() over several frames', async () => {
      const { engine, scheduler } = setupWithCamera(false);
      await engine.init();
      scheduler.flush(0);

      engine.goTo({ position: [40, 30, 0], target: [0, 0, 0] });
      scheduler.flush(100);
      scheduler.flush(200);
      const partway = engine.cameraView?.position[0] ?? 0;
      for (let time = 300; time < 5000 && scheduler.pendingCount > 0; time += 100) {
        scheduler.flush(time);
      }

      expect(partway).toBeGreaterThan(0);
      expect(partway).toBeLessThan(40);
      expect(engine.cameraView?.position[0]).toBeCloseTo(40);
      expect(scheduler.pendingCount).toBe(0);
    });

    it('jumps at once when the user prefers reduced motion', async () => {
      const { engine } = setupWithCamera(true);
      await engine.init();

      engine.goTo({ position: [40, 30, 0], target: [0, 0, 0] });

      expect(engine.cameraView?.position[0]).toBeCloseTo(40);
    });

    it('jumps at once in deterministic mode', async () => {
      const element = new FakeControlElement();
      const { engine } = setup({
        canvas: asHtmlElement(element) as HTMLCanvasElement,
        camera,
        deterministic: true,
        platform: { prefersReducedMotion: () => false },
      });
      await engine.init();

      engine.goTo({ position: [40, 30, 0], target: [0, 0, 0] });

      expect(engine.cameraView?.position[0]).toBeCloseTo(40);
    });

    it('performs camera actions once running', async () => {
      const { engine } = setupWithCamera(true);
      await engine.init();
      const before = engine.cameraView;

      engine.perform({ type: 'orbit', direction: 'left' });

      expect(engine.cameraView?.position).not.toEqual(before?.position);
    });

    it('refuses perform() without camera configuration or before init', async () => {
      const { engine } = setup();
      await engine.init();
      expect(() => {
        engine.perform({ type: 'zoom', direction: 'in' });
      }).toThrow('requires the "camera" option');

      const notStarted = setupWithCamera(false).engine;
      expect(() => {
        notStarted.perform({ type: 'zoom', direction: 'in' });
      }).toThrow('state "created"');
    });

    it('refuses goTo() without camera configuration or before init', async () => {
      const { engine } = setup();
      await engine.init();
      expect(() => {
        engine.goTo(camera.view);
      }).toThrow('requires the "camera" option');

      const notStarted = setupWithCamera(false).engine;
      expect(() => {
        notStarted.goTo(camera.view);
      }).toThrow('state "created"');
    });
  });

  it('cleans up and rejects when the renderer cannot be created (no WebGL2)', async () => {
    const { engine, scheduler, sizes } = setup({
      platform: {
        createRenderer: () => {
          throw new Error('WebGL2 not available');
        },
      },
    });
    const disposed = vi.fn();
    engine.events.on('disposed', disposed);

    await expect(engine.init()).rejects.toThrow('Subsystem "renderer" failed to initialize');
    expect(disposed).toHaveBeenCalledOnce();
    expect(scheduler.requests).toBe(0);
    expect(sizes.observedCount).toBe(0);
    await expect(engine.init()).rejects.toThrow('state "disposed"');
  });

  describe('model assets', () => {
    it('creates the model loader lazily with the initialized renderer and shares the cache with subsystems', async () => {
      const log: string[] = [];
      const { loader, finish } = loggedModelLoader(log);
      const createModelLoader = vi.fn(() => loader);
      let context: EngineContext | undefined;
      const { engine, renderer } = setup({
        subsystems: [
          (ctx) => {
            context = ctx;
            return logged('world', log);
          },
        ],
        platform: { createModelLoader },
      });
      expect(context?.assets).toBe(engine.assets);

      await engine.init();
      expect(createModelLoader).not.toHaveBeenCalled();

      const handle = engine.assets.acquire('pillar.glb');
      finish('pillar.glb');
      await handle;
      expect(createModelLoader).toHaveBeenCalledExactlyOnceWith(renderer);
    });

    it('frees cached models before the subsystems and the renderer on dispose', async () => {
      const log: string[] = [];
      const { loader, finish } = loggedModelLoader(log);
      const renderer = new FakeRenderer();
      renderer.dispose = () => {
        log.push('dispose:renderer');
      };
      const { engine } = setup({
        subsystems: [() => logged('world', log)],
        platform: { createModelLoader: () => loader, createRenderer: () => renderer },
      });
      await engine.init();
      const pending = engine.assets.acquire('pillar.glb');
      finish('pillar.glb');
      await pending;

      engine.dispose();
      expect(log).toEqual([
        'init:world',
        'load:pillar.glb',
        'free:pillar.glb',
        'dispose:model-loader',
        'dispose:world',
        'dispose:renderer',
      ]);
    });

    it('settles init quietly when disposed while a subsystem is still loading a model', async () => {
      const log: string[] = [];
      const { loader } = loggedModelLoader(log);
      let released = false;
      const { engine } = setup({
        platform: { createModelLoader: () => loader },
        subsystems: [
          (ctx) => ({
            name: 'world',
            init: async () => {
              const handle = await ctx.assets.acquire('slow.glb');
              handle.release();
            },
            dispose: () => {
              released = true;
            },
          }),
        ],
      });
      const ready = vi.fn();
      engine.events.on('ready', ready);

      const init = engine.init();
      // Si chiude solo quando il sottosistema sta davvero aspettando il modello.
      await vi.waitFor(() => {
        expect(log).toContain('load:slow.glb');
      });
      engine.dispose();

      await expect(init).resolves.toBeUndefined();
      expect(ready).not.toHaveBeenCalled();
      expect(released).toBe(true);
      expect(log).toEqual(['load:slow.glb', 'dispose:model-loader']);
    });
  });

  it('exposes the renderer counters only while running', async () => {
    const { engine, renderer } = setup();
    expect(engine.renderStats).toBeUndefined();
    await engine.init();
    renderer.info.memory.geometries = 4;
    renderer.info.memory.textures = 2;
    renderer.info.render.calls = 7;
    renderer.info.render.triangles = 1200;
    expect(engine.renderStats).toEqual({
      geometries: 4,
      textures: 2,
      drawCalls: 7,
      triangles: 1200,
    });
    engine.dispose();
    expect(engine.renderStats).toBeUndefined();
  });
});
