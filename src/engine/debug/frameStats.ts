import type { CameraView } from '../camera/cameraView.ts';
import type { RenderStats } from '../rendering/RendererSubsystem.ts';

/**
 * Misura dei frame disegnati, per il pannello di debug (M1.7).
 *
 * Con il rendering on demand (docs/glossary-3d.md#render-loop) il motore disegna solo quando
 * qualcosa cambia: a scena ferma gli FPS sono 0, ed è il comportamento voluto. Per misurare
 * quanti frame il dispositivo regge, il pannello ha l'opzione "rendering continuo".
 *
 * Gli FPS sono i frame contati nell'ultimo secondo (finestra scorrevole): un valore stabile e
 * facile da interpretare, a differenza dell'inverso dell'ultimo intervallo, che salta.
 */
export class FrameStats {
  private readonly times: number[] = [];
  private readonly windowMs: number;

  constructor(windowMs = 1000) {
    this.windowMs = windowMs;
  }

  /** Registra un frame disegnato all'istante `nowMs` (es. `performance.now()`). */
  record(nowMs: number): void {
    this.times.push(nowMs);
    this.prune(nowMs);
  }

  /** Frame al secondo nella finestra che termina a `nowMs`. */
  fps(nowMs: number): number {
    this.prune(nowMs);
    return (this.times.length * 1000) / this.windowMs;
  }

  /** Durata dell'ultimo intervallo tra due frame, in millisecondi. */
  get lastFrameMs(): number | undefined {
    const last = this.times.at(-1);
    const previous = this.times.at(-2);
    return last === undefined || previous === undefined ? undefined : last - previous;
  }

  private prune(nowMs: number): void {
    while ((this.times[0] ?? nowMs) <= nowMs - this.windowMs) this.times.shift();
  }
}

/** Ciò che il pannello mostra, letto dall'Engine. */
export interface DebugSnapshot {
  readonly fps: number;
  readonly frameMs: number | undefined;
  readonly renderStats: RenderStats | undefined;
  readonly cachedModels: number;
  readonly cameraView: CameraView | undefined;
}

/** Una riga del pannello: chiave stabile (per i test), etichetta e valore già formattato. */
export interface DebugRow {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const vector = (values: readonly number[]): string =>
  values.map((value) => value.toFixed(1)).join(', ');

/**
 * Righe del pannello. Le etichette sono in inglese tecnico e non tradotte: il pannello è uno
 * strumento per chi sviluppa, aperto solo con `?debug`, non parte dell'interfaccia del sito.
 */
export function debugRows(snapshot: DebugSnapshot): DebugRow[] {
  const stats = snapshot.renderStats;
  const missing = '–';
  return [
    { key: 'fps', label: 'FPS', value: integer.format(snapshot.fps) },
    {
      key: 'frame-ms',
      label: 'Frame (ms)',
      value: snapshot.frameMs === undefined ? missing : snapshot.frameMs.toFixed(1),
    },
    // Le draw call sono il costo principale su mobile: vedi docs/glossary-3d.md#draw-call.
    {
      key: 'draw-calls',
      label: 'Draw calls',
      value: stats ? integer.format(stats.drawCalls) : missing,
    },
    {
      key: 'triangles',
      label: 'Triangles',
      value: stats ? integer.format(stats.triangles) : missing,
    },
    {
      key: 'geometries',
      label: 'GPU geometries',
      value: stats ? integer.format(stats.geometries) : missing,
    },
    {
      key: 'textures',
      label: 'GPU textures',
      value: stats ? integer.format(stats.textures) : missing,
    },
    { key: 'models', label: 'Cached models', value: integer.format(snapshot.cachedModels) },
    {
      key: 'camera',
      label: 'Camera',
      value: snapshot.cameraView ? vector(snapshot.cameraView.position) : missing,
    },
    {
      key: 'target',
      label: 'Target',
      value: snapshot.cameraView ? vector(snapshot.cameraView.target) : missing,
    },
  ];
}
