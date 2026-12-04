import { describe, expect, it } from 'vitest';

import { FakeSizeObserver } from './renderingFakes.fixture.ts';
import type { Viewport } from './viewport.ts';
import { ViewportSubsystem } from './ViewportSubsystem.ts';

function setup(initialDpr = 2): {
  subsystem: ViewportSubsystem;
  observer: FakeSizeObserver;
  element: Element;
  changes: Viewport[];
  setDpr: (value: number) => void;
} {
  const observer = new FakeSizeObserver();
  const element = {} as Element;
  const changes: Viewport[] = [];
  let dpr = initialDpr;
  const subsystem = new ViewportSubsystem({
    element,
    tier: 'high',
    observeSize: observer.observe,
    devicePixelRatio: () => dpr,
    onChange: (viewport) => changes.push(viewport),
  });
  return {
    subsystem,
    observer,
    element,
    changes,
    setDpr: (value) => {
      dpr = value;
    },
  };
}

describe('ViewportSubsystem', () => {
  it('starts observing on init and reports each new size', () => {
    const { subsystem, observer, element, changes } = setup();
    subsystem.init();
    expect(observer.observedCount).toBe(1);

    observer.resize(element, 800, 600);
    observer.resize(element, 600, 800);

    expect(changes.map((v) => `${v.width}x${v.height}@${v.pixelRatio}`)).toEqual([
      '800x600@2',
      '600x800@2',
    ]);
    expect(subsystem.viewport).toEqual(changes.at(-1));
  });

  it('ignores repeated identical sizes and empty areas', () => {
    const { subsystem, observer, element, changes } = setup();
    subsystem.init();

    observer.resize(element, 800, 600);
    observer.resize(element, 800, 600);
    observer.resize(element, 0, 0);

    expect(changes).toHaveLength(1);
    expect(subsystem.viewport?.width).toBe(800);
  });

  it('reads the device pixel ratio at every resize', () => {
    const { subsystem, observer, element, changes, setDpr } = setup(1);
    subsystem.init();
    observer.resize(element, 800, 600);
    setDpr(3);
    observer.resize(element, 801, 600);

    expect(changes.map((v) => v.pixelRatio)).toEqual([1, 2]);
  });

  it('stops observing on dispose, idempotently', () => {
    const { subsystem, observer, element, changes } = setup();
    subsystem.init();
    subsystem.dispose();
    subsystem.dispose();

    observer.resize(element, 800, 600);
    expect(observer.observedCount).toBe(0);
    expect(changes).toHaveLength(0);
  });
});
