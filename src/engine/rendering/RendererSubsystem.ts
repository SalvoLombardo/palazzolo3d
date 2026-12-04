import type { Camera, Object3D, WebGLRenderer } from 'three';

import type { Subsystem } from '../core/Subsystem.ts';
import type { QualityTier } from './QualityTier.ts';
import type { Viewport } from './viewport.ts';

/**
 * Contatori del renderer: quante risorse sono sulla GPU e quanto è costato l'ultimo frame.
 * Servono ai test di memoria (carico/scarico deve tornare ai valori iniziali) e al pannello
 * di debug. Vedi docs/glossary-3d.md#draw-call.
 */
export interface RenderStats {
  /** Geometrie e texture attualmente caricate sulla GPU. */
  readonly geometries: number;
  readonly textures: number;
  /** Draw call e triangoli dell'ultimo frame disegnato. */
  readonly drawCalls: number;
  readonly triangles: number;
}

/** La parte del `WebGLRenderer` usata dal motore: permette di sostituirlo nei test. */
export type RendererLike = Pick<
  WebGLRenderer,
  'render' | 'setPixelRatio' | 'setSize' | 'dispose'
> & {
  readonly info: {
    readonly memory: { readonly geometries: number; readonly textures: number };
    readonly render: { readonly calls: number; readonly triangles: number };
  };
};

export type RendererFactory = (canvas: HTMLCanvasElement, tier: QualityTier) => RendererLike;

export interface RendererSubsystemOptions {
  readonly canvas: HTMLCanvasElement;
  readonly tier: QualityTier;
  readonly createRenderer: RendererFactory;
}

/**
 * Possiede il renderer: lo crea in `init` (dove un errore, per esempio WebGL2 assente,
 * passa dalla pulizia ordinata dell'Engine) e lo distrugge in `dispose`, liberando il
 * contesto WebGL. Vedi docs/glossary-3d.md#renderer e #dispose.
 */
export class RendererSubsystem implements Subsystem {
  readonly name = 'renderer';
  private readonly options: RendererSubsystemOptions;
  private current: RendererLike | undefined;

  constructor(options: RendererSubsystemOptions) {
    this.options = options;
  }

  init(): void {
    this.current = this.options.createRenderer(this.options.canvas, this.options.tier);
  }

  /** Il renderer, per chi ne ha bisogno dopo `init` (es. il loader KTX2, ADR-0008). */
  get renderer(): RendererLike {
    if (this.current === undefined) throw new Error('The renderer is not initialized');
    return this.current;
  }

  /** Contatori attuali, o `undefined` prima di `init` e dopo `dispose`. */
  get stats(): RenderStats | undefined {
    if (this.current === undefined) return undefined;
    const { memory, render } = this.current.info;
    return {
      geometries: memory.geometries,
      textures: memory.textures,
      drawCalls: render.calls,
      triangles: render.triangles,
    };
  }

  /**
   * Adatta il canvas al viewport. `updateStyle = false`: le dimensioni visibili del canvas
   * le decide il CSS; il renderer cambia solo i pixel interni (attributi width/height).
   * Così non si scrivono stili inline, coerentemente con la CSP del sito.
   */
  applyViewport(viewport: Viewport): void {
    if (this.current === undefined) return;
    this.current.setPixelRatio(viewport.pixelRatio);
    this.current.setSize(viewport.width, viewport.height, false);
  }

  /** Disegna la scena vista dalla camera. Senza renderer (prima di init) non fa nulla. */
  render(scene: Object3D, camera: Camera): void {
    this.current?.render(scene, camera);
  }

  dispose(): void {
    this.current?.dispose();
    this.current = undefined;
  }
}
