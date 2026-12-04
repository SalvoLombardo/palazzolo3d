import type { Subsystem } from '../core/Subsystem.ts';
import type { QualityTier } from './QualityTier.ts';
import { computeViewport, sameViewport, type Viewport } from './viewport.ts';

/**
 * Osserva le dimensioni CSS di un elemento: chiama `callback(width, height)` a ogni
 * cambiamento e restituisce la funzione per smettere. Nel browser è un `ResizeObserver`
 * (vedi `core/browser.ts`); nei test una versione finta.
 */
export type SizeObserver = (
  element: Element,
  callback: (cssWidth: number, cssHeight: number) => void,
) => () => void;

export interface ViewportSubsystemOptions {
  readonly element: Element;
  readonly tier: QualityTier;
  readonly observeSize: SizeObserver;
  readonly devicePixelRatio: () => number;
  /** Applica il nuovo viewport (renderer, camera) e chiede un nuovo frame. */
  readonly onChange: (viewport: Viewport) => void;
}

/**
 * Tiene il disegno nitido e non deformato a ogni dimensione del canvas: rotazione del
 * telefono, finestra ridimensionata, barra degli indirizzi che compare e scompare.
 *
 * Si osserva il canvas e non la finestra (`resize` del `window`): il canvas può cambiare
 * dimensione anche senza che cambi la finestra (layout, pannelli laterali).
 * Il device pixel ratio viene riletto a ogni cambiamento; lo spostamento della finestra
 * su un monitor con DPR diverso, senza cambio di dimensioni, sarà gestito in M7 insieme
 * all'adattamento dei livelli di qualità.
 */
export class ViewportSubsystem implements Subsystem {
  readonly name = 'viewport';
  private readonly options: ViewportSubsystemOptions;
  private current: Viewport | undefined;
  private stopObserving: (() => void) | undefined;

  constructor(options: ViewportSubsystemOptions) {
    this.options = options;
  }

  /** Ultimo viewport applicato, o `undefined` se il canvas non ha ancora dimensioni. */
  get viewport(): Viewport | undefined {
    return this.current;
  }

  init(): void {
    this.stopObserving = this.options.observeSize(this.options.element, this.handleResize);
  }

  dispose(): void {
    this.stopObserving?.();
    this.stopObserving = undefined;
  }

  private readonly handleResize = (cssWidth: number, cssHeight: number): void => {
    const next = computeViewport(
      cssWidth,
      cssHeight,
      this.options.devicePixelRatio(),
      this.options.tier,
    );
    if (next === undefined || sameViewport(this.current, next)) return;
    this.current = next;
    this.options.onChange(next);
  };
}
