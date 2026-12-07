import type { Subsystem } from '../core/Subsystem.ts';

/**
 * Selezione con un clic o un tocco sulla scena (M4.5.1, ADR-0020).
 *
 * Sullo stesso canvas il dito e il mouse muovono anche la camera (`OrbitControls`): un
 * trascinamento ruota la vista e non deve selezionare niente. Si considera quindi un **tocco**
 * solo un puntatore che si alza vicino a dove si era abbassato (`TAP_SLOP_PX`), senza che un
 * secondo dito sia intervenuto (un pizzico). Per il mouse vale solo il tasto principale.
 *
 * Il punto del tocco si converte in **coordinate normalizzate del dispositivo** (NDC): da −1 a
 * 1 sulla larghezza e sull'altezza del canvas, con la Y verso l'alto (nello schermo cresce
 * verso il basso). Da lì il raggio lo lancia chi riceve `pick` (`Engine`), con la camera:
 * docs/glossary-3d.md#raycasting.
 */

/** Spostamento massimo, in pixel CSS, perché un gesto conti come tocco e non trascinamento. */
export const TAP_SLOP_PX = 6;

/** L'elemento che riceve i puntatori: il canvas nel browser, un finto elemento nei test. */
export interface PointerElement {
  addEventListener(type: string, listener: (event: PointerEvent) => void): void;
  removeEventListener(type: string, listener: (event: PointerEvent) => void): void;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}

export interface PickingOptions {
  readonly element: PointerElement;
  /** Riceve il tocco in coordinate normalizzate del dispositivo. */
  readonly pick: (ndcX: number, ndcY: number) => void;
}

/** Da pixel CSS dentro un rettangolo a coordinate normalizzate del dispositivo. */
export function toNdc(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): [x: number, y: number] {
  return [
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -(((clientY - rect.top) / rect.height) * 2 - 1),
  ];
}

export class PickingSubsystem implements Subsystem {
  readonly name = 'picking';
  private readonly options: PickingOptions;
  /** Puntatori premuti ora, con il punto in cui si sono abbassati. */
  private readonly down = new Map<number, { x: number; y: number }>();
  /** Diventa falso appena il gesto smette di essere un tocco (secondo dito, spostamento). */
  private tapPossible = false;
  private listening = false;

  constructor(options: PickingOptions) {
    this.options = options;
  }

  init(): void {
    const { element } = this.options;
    element.addEventListener('pointerdown', this.handleDown);
    element.addEventListener('pointerup', this.handleUp);
    element.addEventListener('pointercancel', this.handleCancel);
    this.listening = true;
  }

  dispose(): void {
    if (!this.listening) return;
    this.listening = false;
    const { element } = this.options;
    element.removeEventListener('pointerdown', this.handleDown);
    element.removeEventListener('pointerup', this.handleUp);
    element.removeEventListener('pointercancel', this.handleCancel);
    this.down.clear();
  }

  private readonly handleDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Il primo puntatore apre un possibile tocco; un secondo lo trasforma in pizzico.
    this.tapPossible = this.down.size === 0;
    this.down.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };

  private readonly handleUp = (event: PointerEvent): void => {
    const start = this.down.get(event.pointerId);
    this.down.delete(event.pointerId);
    if (start === undefined || !this.tapPossible) return;
    this.tapPossible = false;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_SLOP_PX) return;
    const rect = this.options.element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.options.pick(...toNdc(event.clientX, event.clientY, rect));
  };

  private readonly handleCancel = (event: PointerEvent): void => {
    this.down.delete(event.pointerId);
    this.tapPossible = false;
  };
}
