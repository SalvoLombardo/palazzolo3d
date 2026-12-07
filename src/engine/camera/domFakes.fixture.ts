/**
 * Finto elemento DOM per testare in Node i controlli della camera (convenzione
 * `*.fixture.ts`, docs/testing.md): `OrbitControls` ha bisogno di un elemento su cui
 * registrare i listener, di un documento e di uno stile. Si usa l'`EventTarget` di Node,
 * contando i listener per verificare che il `dispose` li rimuova tutti.
 */
class CountingTarget extends EventTarget {
  private readonly active = new Set<string>();
  private readonly ids = new WeakMap<object, number>();
  private nextId = 1;

  get listenerCount(): number {
    return this.active.size;
  }

  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: AddEventListenerOptions | boolean,
  ): void {
    if (listener !== null) this.active.add(this.key(type, listener));
    super.addEventListener(type, listener, options);
  }

  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: EventListenerOptions | boolean,
  ): void {
    if (listener !== null) this.active.delete(this.key(type, listener));
    super.removeEventListener(type, listener, options);
  }

  private key(type: string, listener: object): string {
    let id = this.ids.get(listener);
    if (id === undefined) {
      id = this.nextId++;
      this.ids.set(listener, id);
    }
    return `${type}#${id}`;
  }
}

export class FakeControlElement extends CountingTarget {
  readonly style: Record<string, string> = {};
  readonly ownerDocument = new CountingTarget();
  readonly clientWidth = 800;
  readonly clientHeight = 600;

  getRootNode(): EventTarget {
    return this.ownerDocument;
  }

  /** Il canvas occupa l'angolo in alto a sinistra della pagina, alle dimensioni dichiarate. */
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
  }

  /**
   * Simula un tocco (mouse o dito) in `x`, `y` pixel: il puntatore si abbassa e si alza,
   * eventualmente spostato di `drift` pixel.
   */
  tap(x: number, y: number, { pointerType = 'mouse', button = 0, drift = 0 } = {}): void {
    const start = { pointerId: 7, pointerType, button, clientX: x, clientY: y };
    this.dispatchEvent(Object.assign(new Event('pointerdown'), start));
    this.dispatchEvent(Object.assign(new Event('pointerup'), { ...start, clientX: x + drift }));
  }

  setPointerCapture(): void {
    // Nel browser vero indirizza al canvas i movimenti successivi del puntatore.
  }

  releasePointerCapture(): void {
    // Vedi setPointerCapture.
  }

  /** Simula un trascinamento con il tasto sinistro del mouse di `dx`, `dy` pixel. */
  drag(dx: number, dy: number): void {
    const start = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 400, clientY: 300 };
    this.dispatchEvent(Object.assign(new Event('pointerdown'), start));
    this.ownerDocument.dispatchEvent(
      Object.assign(new Event('pointermove'), {
        ...start,
        clientX: start.clientX + dx,
        clientY: start.clientY + dy,
      }),
    );
    this.ownerDocument.dispatchEvent(Object.assign(new Event('pointerup'), start));
  }
}

export function asHtmlElement(element: FakeControlElement): HTMLElement {
  return element as unknown as HTMLElement;
}
