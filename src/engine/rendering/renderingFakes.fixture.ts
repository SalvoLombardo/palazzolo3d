import type { RendererLike } from './RendererSubsystem.ts';
import type { SizeObserver } from './ViewportSubsystem.ts';

/**
 * Finti per i test del rendering (convenzione `*.fixture.ts`, vedi docs/testing.md):
 * un renderer che registra le chiamate invece di usare la GPU e un `ResizeObserver`
 * che il test aziona a mano.
 */
export class FakeRenderer implements RendererLike {
  readonly calls: string[] = [];
  renders = 0;
  disposed = 0;
  /** Contatori come quelli di `WebGLRenderer.info`, impostati a mano dai test. */
  readonly info = {
    memory: { geometries: 0, textures: 0 },
    render: { calls: 0, triangles: 0 },
  };

  render(): void {
    this.renders += 1;
  }

  setPixelRatio(value: number): void {
    this.calls.push(`pixelRatio:${value}`);
  }

  setSize(width: number, height: number, updateStyle?: boolean): void {
    this.calls.push(`size:${width}x${height}:${String(updateStyle)}`);
  }

  dispose(): void {
    this.disposed += 1;
  }
}

export class FakeSizeObserver {
  private readonly callbacks = new Map<Element, (width: number, height: number) => void>();

  readonly observe: SizeObserver = (element, callback) => {
    this.callbacks.set(element, callback);
    return () => {
      this.callbacks.delete(element);
    };
  };

  get observedCount(): number {
    return this.callbacks.size;
  }

  /** Simula un cambio di dimensioni CSS dell'elemento. */
  resize(element: Element, width: number, height: number): void {
    this.callbacks.get(element)?.(width, height);
  }
}
