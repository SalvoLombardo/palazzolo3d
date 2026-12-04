import { describe, expect, it, vi } from 'vitest';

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
});
