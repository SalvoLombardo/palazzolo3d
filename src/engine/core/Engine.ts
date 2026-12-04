import { browserFrameScheduler, documentVisibility } from './browser.ts';
import { EventBus } from './EventBus.ts';
import { RenderLoop, type FrameScheduler, type VisibilitySource } from './RenderLoop.ts';
import type { Subsystem } from './Subsystem.ts';
import { SubsystemGroup } from './SubsystemGroup.ts';

/** Eventi emessi dall'Engine verso chi lo usa (`app/`). Cresceranno con le milestone. */
export interface EngineEvents {
  /** Sottosistemi pronti e primo frame richiesto. */
  ready: undefined;
  /** Tutte le risorse sono state liberate. */
  disposed: undefined;
}

export interface EngineOptions {
  /** Sottosistemi in ordine di inizializzazione (vengono distrutti in ordine inverso). */
  readonly subsystems: readonly Subsystem[];
  /** Disegna un frame. In M1.2 sarà fornito dal sottosistema di rendering. */
  readonly render: () => void;
  /** Per i test; nel browser si usano `requestAnimationFrame` e `document`. */
  readonly scheduler?: FrameScheduler;
  readonly visibility?: VisibilitySource;
}

type EngineState = 'created' | 'initializing' | 'running' | 'disposed';

/**
 * Il punto d'ingresso del motore: possiede i sottosistemi, il render loop e il bus di
 * eventi, e ne orchestra il ciclo di vita.
 *
 *   const engine = new Engine({ subsystems, render });
 *   engine.events.on('ready', () => …);
 *   await engine.init();
 *   …
 *   engine.dispose();   // obbligatorio quando la vista 3D viene chiusa
 *
 * In M1.1 riceve sottosistemi e funzione di rendering dall'esterno; dalle tappe
 * successive creerà da sé renderer, camera e input a partire da canvas e descrittore
 * del mondo (docs/architecture.md#53-avvio-della-pagina-esplora).
 */
export class Engine {
  readonly events = new EventBus<EngineEvents>();
  private readonly group: SubsystemGroup;
  private readonly loop: RenderLoop;
  private state: EngineState = 'created';

  constructor(options: EngineOptions) {
    this.group = new SubsystemGroup(options.subsystems);
    this.loop = new RenderLoop({
      scheduler: options.scheduler ?? browserFrameScheduler(),
      visibility: options.visibility ?? documentVisibility(),
      update: (dtSeconds) => this.group.update(dtSeconds),
      render: options.render,
    });
  }

  get isRunning(): boolean {
    return this.state === 'running';
  }

  async init(): Promise<void> {
    if (this.state !== 'created') {
      throw new Error(`Engine.init() called in state "${this.state}"`);
    }
    this.state = 'initializing';
    try {
      await this.group.init();
    } catch (error) {
      // I sottosistemi sono già stati liberati dal gruppo; resta da chiudere il resto.
      this.dispose();
      throw error;
    }
    // dispose() durante l'inizializzazione: niente avvio, niente evento "ready".
    if (this.group.isDisposed) return;

    this.state = 'running';
    this.loop.start();
    this.events.emit('ready');
  }

  /** Chiede di ridisegnare la scena al prossimo frame (rendering on demand). */
  invalidate(): void {
    this.loop.invalidate();
  }

  /** Ferma il loop e distrugge i sottosistemi in ordine inverso. Idempotente. */
  dispose(): void {
    if (this.state === 'disposed') return;
    this.state = 'disposed';
    this.loop.dispose();
    try {
      this.group.dispose();
    } finally {
      this.events.emit('disposed');
      this.events.clear();
    }
  }
}
