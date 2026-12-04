import { describe, expect, it, vi } from 'vitest';

import {
  ExploreSession,
  type ExploreSessionOptions,
  type ExploreState,
  type LoadingStep,
} from './session.ts';
import type { Viewer } from './viewer.ts';

/** Una promessa risolvibile dall'esterno: il test decide quando "arriva" il risultato. */
function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeViewer(ready: Promise<void> = Promise.resolve()): Viewer & { disposed: number } {
  const viewer = {
    ready,
    disposed: 0,
    dispose: () => {
      viewer.disposed += 1;
    },
  };
  return viewer;
}

function setup(overrides: Partial<ExploreSessionOptions> = {}): {
  session: ExploreSession;
  states: ExploreState[];
  steps: LoadingStep[];
  reportError: ReturnType<typeof vi.fn>;
} {
  const states: ExploreState[] = [];
  const steps: LoadingStep[] = [];
  const reportError = vi.fn();
  const session = new ExploreSession({
    isSupported: () => true,
    loadViewer: () => Promise.resolve(fakeViewer()),
    setState: (state) => states.push(state),
    reportProgress: (step) => steps.push(step),
    reportError,
    ...overrides,
  });
  return { session, states, steps, reportError };
}

describe('ExploreSession', () => {
  it('goes from loading to ready', async () => {
    const { session, states } = setup();
    await session.start();
    expect(states).toEqual(['loading', 'ready']);
  });

  it('reports the engine download, then the scene start, before ready', async () => {
    const viewerLoad = deferred<Viewer>();
    const ready = deferred<undefined>();
    const { session, states, steps } = setup({ loadViewer: () => viewerLoad.promise });

    const started = session.start();
    expect(states).toEqual(['loading']);
    expect(steps).toEqual(['engine']);

    viewerLoad.resolve(fakeViewer(ready.promise));
    await vi.waitFor(() => {
      expect(steps).toEqual(['engine', 'scene']);
    });
    expect(states).toEqual(['loading']);

    ready.resolve(undefined);
    await started;
    expect(states).toEqual(['loading', 'ready']);
  });

  it('reports no loading step when WebGL2 is missing or after closing', async () => {
    const unsupported = setup({ isSupported: () => false });
    await unsupported.session.start();
    expect(unsupported.steps).toEqual([]);

    const viewerLoad = deferred<Viewer>();
    const closing = setup({ loadViewer: () => viewerLoad.promise });
    const started = closing.session.start();
    closing.session.close();
    viewerLoad.resolve(fakeViewer());
    await started;
    expect(closing.steps).toEqual(['engine']);
  });

  it('never downloads the viewer when WebGL2 is missing', async () => {
    const loadViewer = vi.fn();
    const { session, states } = setup({ isSupported: () => false, loadViewer });
    await session.start();
    expect(states).toEqual(['unsupported']);
    expect(loadViewer).not.toHaveBeenCalled();
  });

  it('shows an error and reports it when the download fails', async () => {
    const failure = new Error('network');
    const { session, states, reportError } = setup({
      loadViewer: () => Promise.reject(failure),
    });
    await session.start();
    expect(states).toEqual(['loading', 'error']);
    expect(reportError).toHaveBeenCalledWith(failure);
  });

  it('disposes the viewer when the engine fails to start', async () => {
    const viewer = fakeViewer(Promise.reject(new Error('no context')));
    const { session, states } = setup({ loadViewer: () => Promise.resolve(viewer) });
    await session.start();
    expect(states).toEqual(['loading', 'error']);
    expect(viewer.disposed).toBe(1);
  });

  it('disposes a viewer that arrives after the page was closed', async () => {
    const download = deferred<Viewer>();
    const viewer = fakeViewer();
    const { session, states } = setup({ loadViewer: () => download.promise });

    const started = session.start();
    session.close();
    download.resolve(viewer);
    await started;

    expect(states).toEqual(['loading']);
    expect(viewer.disposed).toBe(1);
  });

  it('does not show ready when closed while the engine is starting', async () => {
    const ready = deferred<undefined>();
    const viewer = fakeViewer(ready.promise);
    const { session, states } = setup({ loadViewer: () => Promise.resolve(viewer) });

    const started = session.start();
    await Promise.resolve();
    await Promise.resolve();
    session.close();
    ready.resolve(undefined);
    await started;

    expect(states).toEqual(['loading']);
    expect(viewer.disposed).toBe(1);
  });

  it('ignores late failures after close and closes only once', async () => {
    const download = deferred<Viewer>();
    const { session, states, reportError } = setup({ loadViewer: () => download.promise });

    const started = session.start();
    session.close();
    session.close();
    download.reject(new Error('aborted'));
    await started;

    expect(states).toEqual(['loading']);
    expect(reportError).not.toHaveBeenCalled();
  });
});
