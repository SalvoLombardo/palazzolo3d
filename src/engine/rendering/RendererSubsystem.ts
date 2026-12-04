import type { Camera, Object3D, WebGLRenderer } from 'three';

import type { Subsystem } from '../core/Subsystem.ts';
import type { QualityTier } from './QualityTier.ts';
import type { Viewport } from './viewport.ts';

/** La parte del `WebGLRenderer` usata dal motore: permette di sostituirlo nei test. */
export type RendererLike = Pick<WebGLRenderer, 'render' | 'setPixelRatio' | 'setSize' | 'dispose'>;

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
  private renderer: RendererLike | undefined;

  constructor(options: RendererSubsystemOptions) {
    this.options = options;
  }

  init(): void {
    this.renderer = this.options.createRenderer(this.options.canvas, this.options.tier);
  }

  /**
   * Adatta il canvas al viewport. `updateStyle = false`: le dimensioni visibili del canvas
   * le decide il CSS; il renderer cambia solo i pixel interni (attributi width/height).
   * Così non si scrivono stili inline, coerentemente con la CSP del sito.
   */
  applyViewport(viewport: Viewport): void {
    if (this.renderer === undefined) return;
    this.renderer.setPixelRatio(viewport.pixelRatio);
    this.renderer.setSize(viewport.width, viewport.height, false);
  }

  /** Disegna la scena vista dalla camera. Senza renderer (prima di init) non fa nulla. */
  render(scene: Object3D, camera: Camera): void {
    this.renderer?.render(scene, camera);
  }

  dispose(): void {
    this.renderer?.dispose();
    this.renderer = undefined;
  }
}
