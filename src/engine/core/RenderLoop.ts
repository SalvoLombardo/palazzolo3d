/**
 * Il render loop del motore: a ogni frame aggiorna lo stato e ridisegna.
 * Vedi docs/glossary-3d.md#render-loop.
 *
 * Il browser offre `requestAnimationFrame(callback)`: chiama `callback` una volta, subito
 * prima del prossimo aggiornamento dello schermo (60–120 volte al secondo). Un loop
 * "classico" si richiama a ogni frame per sempre. Qui invece si fa **rendering on
 * demand**: si chiede un nuovo frame solo se
 * - qualcuno ha chiamato `invalidate()` (es. l'utente ha mosso la camera), oppure
 * - un sottosistema ha risposto "sto ancora animando" da `update`.
 * Con la scena ferma la GPU resta a riposo: su un telefono è la differenza tra una
 * batteria che dura e una che si scarica in mezz'ora.
 *
 * Scheduler e visibilità della pagina sono iniettati (vedi `browser.ts` per le versioni
 * reali): così i test possono far avanzare il tempo frame per frame, senza browser.
 */

/** Astrazione di `requestAnimationFrame` / `cancelAnimationFrame`. */
export interface FrameScheduler {
  /** Pianifica `callback` per il prossimo frame; riceve l'istante in millisecondi. */
  request(callback: (timeMs: number) => void): number;
  cancel(handle: number): void;
}

/** Astrazione di `document.visibilityState`. */
export interface VisibilitySource {
  isHidden(): boolean;
  /** Registra un listener per i cambi di visibilità; restituisce la funzione per rimuoverlo. */
  onChange(listener: () => void): () => void;
}

export interface RenderLoopOptions {
  readonly scheduler: FrameScheduler;
  readonly visibility: VisibilitySource;
  /** Avanza lo stato; `true` = serve un altro frame. */
  readonly update: (dtSeconds: number) => boolean;
  /** Disegna il frame (in M1.2: `renderer.render(scene, camera)`). */
  readonly render: () => void;
  /**
   * Massimo `dt` passato a `update`. Se il browser rallenta (scheda in background, debugger,
   * telefono sotto sforzo) un frame può arrivare dopo secondi: senza limite un'animazione
   * "salterebbe" in avanti tutta in un colpo.
   */
  readonly maxDeltaSeconds?: number;
}

const DEFAULT_MAX_DELTA_SECONDS = 0.1;

export class RenderLoop {
  private readonly options: RenderLoopOptions;
  private readonly maxDeltaSeconds: number;
  private handle: number | undefined;
  private lastTimeMs: number | undefined;
  private needsFrame = false;
  private started = false;
  private disposed = false;
  private unsubscribeVisibility: (() => void) | undefined;

  constructor(options: RenderLoopOptions) {
    this.options = options;
    this.maxDeltaSeconds = options.maxDeltaSeconds ?? DEFAULT_MAX_DELTA_SECONDS;
  }

  /** Vero se è stato chiesto un frame che non è ancora arrivato. */
  get isFramePending(): boolean {
    return this.handle !== undefined;
  }

  /** Avvia il loop e disegna il primo frame. */
  start(): void {
    if (this.disposed) throw new Error('Cannot start a disposed RenderLoop');
    if (this.started) return;
    this.started = true;
    this.unsubscribeVisibility = this.options.visibility.onChange(this.handleVisibilityChange);
    this.invalidate();
  }

  /** Chiede di ridisegnare: più chiamate prima del frame producono un solo frame. */
  invalidate(): void {
    this.needsFrame = true;
    this.scheduleFrame();
  }

  /** Ferma il loop e rimuove il listener di visibilità. Idempotente. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelFrame();
    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = undefined;
  }

  private scheduleFrame(): void {
    if (!this.started || this.disposed || this.handle !== undefined) return;
    if (this.options.visibility.isHidden()) return;
    this.handle = this.options.scheduler.request(this.frame);
  }

  private cancelFrame(): void {
    if (this.handle === undefined) return;
    this.options.scheduler.cancel(this.handle);
    this.handle = undefined;
  }

  // Arrow function: viene passata come callback e deve mantenere `this`.
  private readonly frame = (timeMs: number): void => {
    this.handle = undefined;
    // Primo frame dopo una pausa: dt = 0, così il tempo passato fermi non conta.
    const dtSeconds =
      this.lastTimeMs === undefined
        ? 0
        : Math.min(Math.max((timeMs - this.lastTimeMs) / 1000, 0), this.maxDeltaSeconds);
    this.lastTimeMs = timeMs;
    this.needsFrame = false;

    const animating = this.options.update(dtSeconds);
    this.options.render();

    if (animating) {
      this.needsFrame = true;
      this.scheduleFrame();
    } else if (!this.isFramePending) {
      // Nessuno anima e nessuno ha chiamato `invalidate()` durante update/render (che
      // avrebbe già pianificato il frame successivo): il loop va a riposo.
      this.lastTimeMs = undefined;
    }
  };

  // Il browser rallenta già da solo i frame delle schede nascoste; fermarsi esplicitamente
  // rende il comportamento uguale ovunque e azzera il dt alla ripresa.
  private readonly handleVisibilityChange = (): void => {
    if (this.options.visibility.isHidden()) {
      if (this.handle !== undefined) this.needsFrame = true;
      this.cancelFrame();
      this.lastTimeMs = undefined;
    } else if (this.needsFrame) {
      this.scheduleFrame();
    }
  };
}
