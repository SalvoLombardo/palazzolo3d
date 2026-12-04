import type { FrameScheduler, VisibilitySource } from './RenderLoop.ts';

/**
 * Implementazioni reali, basate sulle API del browser, delle astrazioni usate dal
 * RenderLoop. Sono volutamente sottilissime: tutta la logica sta in RenderLoop, testata
 * con versioni finte; queste si verificano negli e2e, nel browser vero.
 */

export function browserFrameScheduler(): FrameScheduler {
  return {
    request: (callback) => window.requestAnimationFrame(callback),
    cancel: (handle) => {
      window.cancelAnimationFrame(handle);
    },
  };
}

export function documentVisibility(): VisibilitySource {
  return {
    isHidden: () => document.visibilityState === 'hidden',
    onChange: (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => {
        document.removeEventListener('visibilitychange', listener);
      };
    },
  };
}
