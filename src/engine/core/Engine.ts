import { Scene, type PerspectiveCamera } from 'three';

import { applyAspect, createCamera } from '../camera/createCamera.ts';
import { createRenderer } from '../rendering/createRenderer.ts';
import { DEFAULT_QUALITY_TIER, type QualityTier } from '../rendering/QualityTier.ts';
import { RendererSubsystem, type RendererFactory } from '../rendering/RendererSubsystem.ts';
import type { Viewport } from '../rendering/viewport.ts';
import { ViewportSubsystem, type SizeObserver } from '../rendering/ViewportSubsystem.ts';
import {
  browserFrameScheduler,
  documentVisibility,
  resizeObserverSize,
  windowDevicePixelRatio,
} from './browser.ts';
import { EventBus } from './EventBus.ts';
import { RenderLoop, type FrameScheduler, type VisibilitySource } from './RenderLoop.ts';
import type { Subsystem } from './Subsystem.ts';
import { SubsystemGroup } from './SubsystemGroup.ts';

/** Eventi emessi dall'Engine verso chi lo usa (`app/`). Cresceranno con le milestone. */
export interface EngineEvents {
  /** Sottosistemi pronti e primo frame richiesto. */
  ready: undefined;
  /** Il canvas ha cambiato dimensioni (pixel CSS). */
  resized: Viewport;
  /** Tutte le risorse sono state liberate. */
  disposed: undefined;
}

/**
 * Tutto ciò che il motore chiede al browser. Nel browser si usano le implementazioni
 * reali (`browser.ts`, `createRenderer.ts`); i test sostituiscono ciò che serve, così la
 * logica del motore si verifica in Node, senza GPU.
 */
export interface EnginePlatform {
  readonly scheduler: FrameScheduler;
  readonly visibility: VisibilitySource;
  readonly observeSize: SizeObserver;
  readonly devicePixelRatio: () => number;
  readonly createRenderer: RendererFactory;
}

export interface EngineOptions {
  /** Il `<canvas>` in cui disegnare; le sue dimensioni visibili le decide il CSS. */
  readonly canvas: HTMLCanvasElement;
  readonly quality?: QualityTier;
  /**
   * Sottosistemi aggiuntivi, inizializzati dopo quelli di base (renderer, viewport) e
   * distrutti prima. Temporaneo: camera, input e mondo diventeranno sottosistemi interni
   * nelle prossime tappe.
   */
  readonly subsystems?: readonly Subsystem[];
  readonly platform?: Partial<EnginePlatform>;
}

type EngineState = 'created' | 'initializing' | 'running' | 'disposed';

function browserPlatform(): EnginePlatform {
  return {
    scheduler: browserFrameScheduler(),
    visibility: documentVisibility(),
    observeSize: resizeObserverSize(),
    devicePixelRatio: windowDevicePixelRatio(),
    createRenderer,
  };
}

/**
 * Il punto d'ingresso del motore: possiede scena, camera, sottosistemi, render loop e bus
 * di eventi, e ne orchestra il ciclo di vita.
 *
 *   const engine = new Engine({ canvas });
 *   engine.events.on('ready', () => …);
 *   await engine.init();
 *   …
 *   engine.dispose();   // obbligatorio quando la vista 3D viene chiusa
 */
export class Engine {
  readonly events = new EventBus<EngineEvents>();
  /**
   * Radice del grafo della scena: l'albero di tutti gli oggetti 3D. Vedi
   * docs/glossary-3d.md#scene-graph. Esposta per i livelli del mondo e per i test;
   * `app/` non la manipola direttamente.
   */
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera = createCamera();
  readonly quality: QualityTier;

  private readonly rendererSubsystem: RendererSubsystem;
  private readonly viewportSubsystem: ViewportSubsystem;
  private readonly group: SubsystemGroup;
  private readonly loop: RenderLoop;
  private state: EngineState = 'created';

  constructor(options: EngineOptions) {
    const platform: EnginePlatform = { ...browserPlatform(), ...options.platform };
    this.quality = options.quality ?? DEFAULT_QUALITY_TIER;

    this.rendererSubsystem = new RendererSubsystem({
      canvas: options.canvas,
      tier: this.quality,
      createRenderer: platform.createRenderer,
    });
    this.viewportSubsystem = new ViewportSubsystem({
      element: options.canvas,
      tier: this.quality,
      observeSize: platform.observeSize,
      devicePixelRatio: platform.devicePixelRatio,
      onChange: this.handleViewportChange,
    });
    // L'ordine conta: il renderer deve esistere prima che il viewport gli applichi le
    // dimensioni; alla chiusura il renderer sarà l'ultimo a essere distrutto.
    this.group = new SubsystemGroup([
      this.rendererSubsystem,
      this.viewportSubsystem,
      ...(options.subsystems ?? []),
    ]);
    this.loop = new RenderLoop({
      scheduler: platform.scheduler,
      visibility: platform.visibility,
      update: (dtSeconds) => this.group.update(dtSeconds),
      render: () => {
        this.rendererSubsystem.render(this.scene, this.camera);
      },
    });
  }

  get isRunning(): boolean {
    return this.state === 'running';
  }

  /** Ultimo viewport misurato, o `undefined` se il canvas non ha ancora dimensioni. */
  get viewport(): Viewport | undefined {
    return this.viewportSubsystem.viewport;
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

  private readonly handleViewportChange = (viewport: Viewport): void => {
    this.rendererSubsystem.applyViewport(viewport);
    applyAspect(this.camera, viewport.aspect);
    // Dopo un ridimensionamento il contenuto del canvas va ridisegnato: il browser
    // svuota il canvas quando cambiano i suoi attributi width/height.
    this.invalidate();
    this.events.emit('resized', viewport);
  };
}
