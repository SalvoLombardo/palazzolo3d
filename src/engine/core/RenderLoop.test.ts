import { beforeEach, describe, expect, it } from 'vitest';

import { FakeScheduler, FakeVisibility } from './frameFakes.fixture.ts';
import { RenderLoop } from './RenderLoop.ts';

describe('RenderLoop', () => {
  let scheduler: FakeScheduler;
  let visibility: FakeVisibility;
  let deltas: number[];
  let renders: number;
  let animatingFrames: number;

  function createLoop(maxDeltaSeconds?: number): RenderLoop {
    return new RenderLoop({
      scheduler,
      visibility,
      update: (dt) => {
        deltas.push(dt);
        if (animatingFrames > 0) {
          animatingFrames -= 1;
          return true;
        }
        return false;
      },
      render: () => {
        renders += 1;
      },
      ...(maxDeltaSeconds === undefined ? {} : { maxDeltaSeconds }),
    });
  }

  beforeEach(() => {
    scheduler = new FakeScheduler();
    visibility = new FakeVisibility();
    deltas = [];
    renders = 0;
    animatingFrames = 0;
  });

  it('renders one frame on start, then stays idle when nothing changes', () => {
    const loop = createLoop();
    loop.start();
    scheduler.flush(1000);

    expect(renders).toBe(1);
    expect(deltas).toEqual([0]);
    expect(loop.isFramePending).toBe(false);
  });

  it('keeps rendering while a subsystem is animating, with dt in seconds', () => {
    animatingFrames = 2;
    const loop = createLoop();
    loop.start();

    scheduler.flush(1000);
    scheduler.flush(1016);
    scheduler.flush(1032);
    scheduler.flush(1048);

    expect(renders).toBe(3);
    expect(deltas.map((dt) => Number(dt.toFixed(3)))).toEqual([0, 0.016, 0.016]);
  });

  it('coalesces several invalidate() calls into a single frame', () => {
    const loop = createLoop();
    loop.start();
    loop.invalidate();
    loop.invalidate();

    expect(scheduler.requests).toBe(1);
    scheduler.flush(0);
    expect(renders).toBe(1);
  });

  it('wakes up on invalidate() after being idle, starting again from dt = 0', () => {
    const loop = createLoop();
    loop.start();
    scheduler.flush(1000);

    loop.invalidate();
    scheduler.flush(5000);

    expect(deltas).toEqual([0, 0]);
    expect(renders).toBe(2);
  });

  it('renders another frame when invalidated during update', () => {
    const loop = createLoop();
    let invalidated = false;
    const reentrant = new RenderLoop({
      scheduler,
      visibility,
      update: () => {
        if (!invalidated) {
          invalidated = true;
          reentrant.invalidate();
        }
        return false;
      },
      render: () => {
        renders += 1;
      },
    });
    reentrant.start();
    scheduler.flush(0);
    scheduler.flush(16);

    expect(renders).toBe(2);
    expect(loop.isFramePending).toBe(false);
  });

  it('clamps long gaps to maxDeltaSeconds', () => {
    animatingFrames = 1;
    const loop = createLoop(0.05);
    loop.start();
    scheduler.flush(0);
    scheduler.flush(3000);

    expect(deltas).toEqual([0, 0.05]);
  });

  it('does not render while the page is hidden and resumes when visible', () => {
    animatingFrames = 10;
    const loop = createLoop();
    loop.start();
    scheduler.flush(0);

    visibility.set(true);
    expect(scheduler.pendingCount).toBe(0);
    loop.invalidate();
    expect(scheduler.pendingCount).toBe(0);

    visibility.set(false);
    expect(scheduler.pendingCount).toBe(1);
    scheduler.flush(60_000);
    // Dopo la pausa il dt riparte da zero: il tempo passato nascosti non conta.
    expect(deltas).toEqual([0, 0]);
  });

  it('does not schedule on visibility if no frame was wanted', () => {
    const loop = createLoop();
    loop.start();
    scheduler.flush(0);

    visibility.set(true);
    visibility.set(false);
    expect(scheduler.pendingCount).toBe(0);
  });

  it('does not render before start, and start is idempotent', () => {
    const loop = createLoop();
    loop.invalidate();
    expect(scheduler.requests).toBe(0);

    loop.start();
    loop.start();
    expect(scheduler.requests).toBe(1);
    expect(visibility.listenerCount).toBe(1);
  });

  it('dispose cancels the pending frame and removes the visibility listener', () => {
    const loop = createLoop();
    loop.start();
    loop.dispose();
    loop.dispose();

    expect(scheduler.pendingCount).toBe(0);
    expect(visibility.listenerCount).toBe(0);
    loop.invalidate();
    expect(scheduler.pendingCount).toBe(0);
    expect(() => {
      loop.start();
    }).toThrow('disposed');
  });
});
