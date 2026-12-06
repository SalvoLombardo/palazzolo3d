import {
  instantiateModel,
  type CameraView,
  type Engine,
  type RenderStats,
  type Viewport,
} from '../../engine';

/**
 * Sonda per i test automatici, presente solo con `?test`.
 *
 * Gli e2e devono verificare cose che il DOM non mostra (l'aspetto della camera, il
 * viewport misurato dal motore, la memoria GPU). Invece di esporre l'Engine intero su
 * `window`, si espone una fotografia di valori semplici e una sola operazione, il ciclo
 * carica/scarica del test di memoria, che lascia la scena esattamente com'era.
 */
export interface ExploreTestSnapshot {
  readonly viewport: Viewport | undefined;
  readonly cameraAspect: number;
  /** Posizione della camera e punto guardato, in metri. */
  readonly cameraView: CameraView | undefined;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  /** Risorse sulla GPU e costo dell'ultimo frame. */
  readonly renderStats: RenderStats | undefined;
  /** Modelli in cache nell'AssetManager. */
  readonly cachedModels: number;
  /** Quota del suolo sotto la camera (M2.4.2), o `undefined` se lì non c'è terreno. */
  readonly groundBelowCamera: number | undefined;
}

export interface ModelCycleResult {
  /** Contatori con il modello in scena e disegnato almeno una volta. */
  readonly loaded: RenderStats | undefined;
  /** Contatori dopo averlo tolto e restituito alla cache. */
  readonly released: RenderStats | undefined;
}

export interface ExploreTestProbe {
  snapshot(): ExploreTestSnapshot;
  /** Carica un modello, lo disegna, lo toglie e lo restituisce alla cache (M1.6.3). */
  cycleModel(url: string): Promise<ModelCycleResult>;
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
      renderStats: engine.renderStats,
      cachedModels: engine.assets.size,
      groundBelowCamera: engine.groundHeightAt(engine.camera.position.x, engine.camera.position.z),
    }),
    cycleModel: async (url) => {
      const handle = await engine.assets.acquire(url);
      const instance = instantiateModel(handle.asset);
      engine.scene.add(instance);
      // Geometrie e texture arrivano sulla GPU solo quando vengono disegnate.
      await nextFrame(engine);
      const loaded = engine.renderStats;
      instance.removeFromParent();
      handle.release();
      await nextFrame(engine);
      return { loaded, released: engine.renderStats };
    },
  };
  return () => {
    delete window.__palazzolo3dTest;
  };
}

/** Chiede un frame e attende che sia stato disegnato. */
function nextFrame(engine: Engine): Promise<void> {
  return new Promise((resolve) => {
    engine.events.once('rendered', () => {
      resolve();
    });
    engine.invalidate();
  });
}
