import { describe, expect, it } from 'vitest';

import type { Subsystem } from './Subsystem.ts';
import { SubsystemGroup } from './SubsystemGroup.ts';

/** Sottosistema finto che registra le chiamate in un diario condiviso. */
function fakeSubsystem(
  name: string,
  log: string[],
  overrides: Partial<Omit<Subsystem, 'name'>> = {},
): Subsystem {
  return {
    name,
    init: () => {
      log.push(`init:${name}`);
    },
    update: () => false,
    dispose: () => {
      log.push(`dispose:${name}`);
    },
    ...overrides,
  };
}

describe('SubsystemGroup', () => {
  it('initializes in order and disposes in reverse order', async () => {
    const log: string[] = [];
    const group = new SubsystemGroup(
      ['renderer', 'camera', 'controls'].map((n) => fakeSubsystem(n, log)),
    );

    await group.init();
    expect(group.isReady).toBe(true);
    group.dispose();

    expect(log).toEqual([
      'init:renderer',
      'init:camera',
      'init:controls',
      'dispose:controls',
      'dispose:camera',
      'dispose:renderer',
    ]);
  });

  it('awaits asynchronous init before starting the next subsystem', async () => {
    const log: string[] = [];
    const slow = fakeSubsystem('assets', log, {
      init: async () => {
        await Promise.resolve();
        log.push('init:assets');
      },
    });
    const group = new SubsystemGroup([slow, fakeSubsystem('world', log)]);

    await group.init();
    expect(log).toEqual(['init:assets', 'init:world']);
  });

  it('supports subsystems without init or update', async () => {
    const log: string[] = [];
    const minimal: Subsystem = { name: 'minimal', dispose: () => log.push('dispose:minimal') };
    const group = new SubsystemGroup([minimal]);

    await group.init();
    expect(group.update(0.016)).toBe(false);
    group.dispose();
    expect(log).toEqual(['dispose:minimal']);
  });

  it('makes dispose idempotent', async () => {
    const log: string[] = [];
    const group = new SubsystemGroup([fakeSubsystem('a', log)]);
    await group.init();

    group.dispose();
    group.dispose();

    expect(log.filter((entry) => entry.startsWith('dispose'))).toEqual(['dispose:a']);
  });

  it('on init failure disposes the failed subsystem and the ready ones, then rejects', async () => {
    const log: string[] = [];
    const failure = new Error('WebGL2 not available');
    const group = new SubsystemGroup([
      fakeSubsystem('a', log),
      fakeSubsystem('b', log, {
        init: () => {
          throw failure;
        },
      }),
      fakeSubsystem('c', log),
    ]);

    const result = group.init();
    await expect(result).rejects.toThrow('Subsystem "b" failed to initialize');
    await expect(result).rejects.toHaveProperty('cause', failure);
    expect(log).toEqual(['init:a', 'dispose:b', 'dispose:a']);
    expect(group.isDisposed).toBe(true);
  });

  it('stops initializing and frees everything when disposed during init', async () => {
    const log: string[] = [];
    let release: () => void = () => undefined;
    const blocked = fakeSubsystem('b', log, {
      init: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    });
    const group = new SubsystemGroup([fakeSubsystem('a', log), blocked, fakeSubsystem('c', log)]);

    const pending = group.init();
    await Promise.resolve();
    group.dispose();
    release();
    await pending;

    expect(log).toEqual(['init:a', 'dispose:a', 'dispose:b']);
    expect(group.isReady).toBe(false);
  });

  it('still disposes a subsystem whose init fails after the group was disposed', async () => {
    const log: string[] = [];
    let fail: (error: Error) => void = () => undefined;
    const loading = fakeSubsystem('loading', log, {
      init: () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    });
    const group = new SubsystemGroup([fakeSubsystem('a', log), loading]);

    const pending = group.init();
    await Promise.resolve();
    group.dispose();
    // Tipico: la chiusura interrompe un caricamento, che quindi fallisce.
    fail(new Error('aborted'));

    await expect(pending).rejects.toThrow('Subsystem "loading" failed to initialize');
    expect(log).toEqual(['init:a', 'dispose:a', 'dispose:loading']);
  });

  it('updates every subsystem and reports whether any is animating', async () => {
    const updated: string[] = [];
    const group = new SubsystemGroup([
      fakeSubsystem('camera', [], {
        update: (dt) => {
          updated.push(`camera:${dt}`);
          return true;
        },
      }),
      fakeSubsystem('world', [], {
        update: (dt) => {
          updated.push(`world:${dt}`);
          return false;
        },
      }),
    ]);

    expect(group.update(0.5)).toBe(false);
    await group.init();

    expect(group.update(0.016)).toBe(true);
    expect(updated).toEqual(['camera:0.016', 'world:0.016']);
  });

  it('disposes all subsystems even when some dispose() throw', async () => {
    const log: string[] = [];
    const group = new SubsystemGroup([
      fakeSubsystem('a', log),
      fakeSubsystem('b', log, {
        dispose: () => {
          throw new Error('leak');
        },
      }),
      fakeSubsystem('c', log),
    ]);
    await group.init();

    expect(() => {
      group.dispose();
    }).toThrow(AggregateError);
    expect(log).toContain('dispose:a');
    expect(log).toContain('dispose:c');
  });

  it('rejects duplicate names and a second init', async () => {
    expect(() => new SubsystemGroup([fakeSubsystem('x', []), fakeSubsystem('x', [])])).toThrow(
      'Duplicate subsystem name: "x"',
    );

    const group = new SubsystemGroup([]);
    await group.init();
    await expect(group.init()).rejects.toThrow('state "ready"');
  });
});
