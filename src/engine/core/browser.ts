import type { SizeObserver } from '../rendering/ViewportSubsystem.ts';
import type { FrameScheduler, VisibilitySource } from './RenderLoop.ts';

/**
 * Implementazioni reali, basate sulle API del browser, delle astrazioni usate dal motore.
 * Sono volutamente sottilissime: tutta la logica sta nelle classi che le ricevono, testate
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

/** `ResizeObserver`: notifica le dimensioni CSS del contenuto dell'elemento. */
export function resizeObserverSize(): SizeObserver {
  return (element, callback) => {
    const observer = new ResizeObserver((entries) => {
      const entry = entries.at(-1);
      if (entry !== undefined) callback(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  };
}

export function windowDevicePixelRatio(): () => number {
  return () => window.devicePixelRatio;
}

/**
 * L'utente ha chiesto al sistema operativo di ridurre le animazioni? Letto a ogni uso
 * (non una volta sola), così si rispetta anche un cambio fatto con la pagina aperta.
 * Vedi docs/accessibility.md.
 */
export function prefersReducedMotionQuery(): () => boolean {
  return () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
