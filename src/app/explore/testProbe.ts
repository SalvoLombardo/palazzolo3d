import {
  instantiateModel,
  type CameraView,
  type Engine,
  type RenderStats,
  type Viewport,
  describeMonuments,
} from '../../engine';

/**
 * Sonda per i test automatici, presente solo con `?test`.
 *
 * Gli e2e devono verificare cose che il DOM non mostra (l'aspetto della camera, il
 * viewport misurato dal motore, la memoria GPU). Invece di esporre l'Engine intero su
 * `window`, si espone una fotografia di valori semplici e due operazioni: il ciclo
 * carica/scarica del test di memoria, che lascia la scena esattamente com'era, e lo
 * spostamento della camera su un'inquadratura qualunque (con gli stessi limiti dei bookmark),
 * per portarla dove nessun bookmark arriva (test dello streaming, M2.5).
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
  /** Zone del mondo in scena (M2.5), in ordine alfabetico. */
  readonly loadedZones: readonly string[];
  /** Monumenti in scena e che cosa mostrano, modello o segnaposto (M4.4). */
  readonly monuments: readonly { readonly id: string; readonly showing: 'model' | 'placeholder' }[];
  /**
   * Punti di interesse in scena (M4.5): se sono selezionati e dove appaiono sul canvas, in
   * pixel CSS (`undefined` se dietro la camera). Gli e2e cliccano lì.
   */
  readonly pois: readonly {
    readonly id: string;
    readonly selected: boolean;
    readonly screen: readonly [x: number, y: number] | undefined;
  }[];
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
  /** Porta la camera su un'inquadratura e attende il frame successivo (`Engine.goTo`). */
  goTo(view: CameraView): Promise<void>;
}

declare global {
  interface Window {
    __palazzolo3dTest?: ExploreTestProbe;
  }
}

/** Installa la sonda; restituisce la funzione che la rimuove. */
export function installTestProbe(
  engine: Engine,
  canvas: HTMLCanvasElement,
  loadedZones: () => readonly string[],
): () => void {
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
      loadedZones: [...loadedZones()].sort(),
      monuments: describeMonuments(engine.scene),
      pois: engine.describePois().map(({ id, selected, position }) => ({
        id,
        selected,
        screen: engine.screenPosition([...position]),
      })),
    }),
    goTo: async (view) => {
      engine.goTo(view);
      // Lo streaming guarda la camera a ogni frame: dopo questo le zone hanno già reagito.
      await nextFrame(engine);
    },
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
