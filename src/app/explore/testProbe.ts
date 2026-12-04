import type { CameraView, Engine, Viewport } from '../../engine';

/**
 * Sonda di sola lettura per i test automatici, presente solo con `?test`.
 *
 * Gli e2e devono verificare cose che il DOM non mostra (l'aspetto della camera, il
 * viewport misurato dal motore). Invece di esporre l'Engine intero su `window`, si espone
 * una fotografia di valori semplici: nessun test può modificare lo stato della scena.
 */
export interface ExploreTestSnapshot {
  readonly viewport: Viewport | undefined;
  readonly cameraAspect: number;
  /** Posizione della camera e punto guardato, in metri. */
  readonly cameraView: CameraView | undefined;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}

export interface ExploreTestProbe {
  snapshot(): ExploreTestSnapshot;
}

declare global {
  interface Window {
    __palazzolo3dTest?: ExploreTestProbe;
  }
}

/** Installa la sonda; restituisce la funzione che la rimuove. */
export function installTestProbe(engine: Engine, canvas: HTMLCanvasElement): () => void {
  window.__palazzolo3dTest = {
    snapshot: () => ({
      viewport: engine.viewport,
      cameraAspect: engine.camera.aspect,
      cameraView: engine.cameraView,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
    }),
  };
  return () => {
    delete window.__palazzolo3dTest;
  };
}
