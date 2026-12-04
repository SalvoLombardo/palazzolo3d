import { describe, expect, it, vi } from 'vitest';

import { Engine } from './Engine.ts';
import { FakeScheduler, FakeVisibility } from './frameFakes.fixture.ts';
import type { Subsystem } from './Subsystem.ts';

function setup(subsystems: Subsystem[]): {
  engine: Engine;
  scheduler: FakeScheduler;
  visibility: FakeVisibility;
  render: ReturnType<typeof vi.fn>;
} {
  const scheduler = new FakeScheduler();
  const visibility = new FakeVisibility();
  const render = vi.fn();
  const engine = new Engine({ subsystems, render, scheduler, visibility });
  return { engine, scheduler, visibility, render };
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
  it('initializes subsystems, emits ready and renders the first frame', async () => {
    const log: string[] = [];
    const { engine, scheduler, render } = setup([logged('a', log), logged('b', log)]);
    const ready = vi.fn();
    engine.events.on('ready', ready);

    await engine.init();
    scheduler.flush(0);

    expect(log).toEqual(['init:a', 'init:b']);
    expect(ready).toHaveBeenCalledOnce();
    expect(engine.isRunning).toBe(true);
    expect(render).toHaveBeenCalledOnce();
  });

  it('renders again on invalidate()', async () => {
    const { engine, scheduler, render } = setup([]);
    await engine.init();
    scheduler.flush(0);

    engine.invalidate();
    scheduler.flush(16);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('disposes in reverse order, stops the loop and clears listeners', async () => {
    const log: string[] = [];
    const { engine, scheduler, visibility } = setup([logged('a', log), logged('b', log)]);
    const disposed = vi.fn();
    engine.events.on('disposed', disposed);
    await engine.init();

    engine.dispose();
    engine.dispose();

    expect(log).toEqual(['init:a', 'init:b', 'dispose:b', 'dispose:a']);
    expect(disposed).toHaveBeenCalledOnce();
    expect(engine.events.listenerCount()).toBe(0);
    expect(scheduler.pendingCount).toBe(0);
    expect(visibility.listenerCount).toBe(0);
    expect(engine.isRunning).toBe(false);
  });

  it('does not start when disposed during init', async () => {
    let release: () => void = () => undefined;
    const dispose = vi.fn();
    const slow: Subsystem = {
      name: 'slow',
      init: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      dispose,
    };
    const { engine, scheduler } = setup([slow]);
    const ready = vi.fn();
    engine.events.on('ready', ready);

    const pending = engine.init();
    engine.dispose();
    release();
    await pending;

    expect(ready).not.toHaveBeenCalled();
    expect(scheduler.requests).toBe(0);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('cleans up and rejects when a subsystem fails to initialize', async () => {
    const { engine, scheduler } = setup([
      {
        name: 'renderer',
        init: () => {
          throw new Error('no WebGL2');
        },
        dispose: vi.fn(),
      },
    ]);
    const disposed = vi.fn();
    engine.events.on('disposed', disposed);

    await expect(engine.init()).rejects.toThrow('Subsystem "renderer" failed to initialize');
    expect(disposed).toHaveBeenCalledOnce();
    expect(scheduler.requests).toBe(0);
    await expect(engine.init()).rejects.toThrow('state "disposed"');
  });
});
