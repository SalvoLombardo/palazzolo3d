import type { FrameScheduler, VisibilitySource } from './RenderLoop.ts';

/**
 * Versioni finte di `requestAnimationFrame` e della visibilità della pagina, usate solo
 * dai test (i file `*.fixture.ts` sono esclusi dalla copertura e mai importati dal codice
 * di produzione). Il test decide quando "arriva" il frame e con quale timestamp.
 */
export class FakeScheduler implements FrameScheduler {
  private nextHandle = 1;
  private readonly pending = new Map<number, (timeMs: number) => void>();
  requests = 0;

  request(callback: (timeMs: number) => void): number {
    const handle = this.nextHandle++;
    this.pending.set(handle, callback);
    this.requests += 1;
    return handle;
  }

  cancel(handle: number): void {
    this.pending.delete(handle);
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  /** Esegue i frame richiesti finora, come farebbe il browser al prossimo refresh. */
  flush(timeMs: number): void {
    const callbacks = [...this.pending.values()];
    this.pending.clear();
    for (const callback of callbacks) callback(timeMs);
  }
}

export class FakeVisibility implements VisibilitySource {
  hidden = false;
  private readonly listeners = new Set<() => void>();

  isHidden(): boolean {
    return this.hidden;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  set(hidden: boolean): void {
    this.hidden = hidden;
    for (const listener of [...this.listeners]) listener();
  }
}
