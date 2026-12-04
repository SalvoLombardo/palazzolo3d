import { Engine, testScene } from '../../engine';
import type { ExploreOptions } from './options.ts';

/**
 * Il viewer 3D della pagina Esplora: crea l'Engine sul canvas e lo collega alla pagina.
 *
 * Questo modulo (e con lui Three.js) viene caricato con un import dinamico da `boot.ts`,
 * solo se il browser supporta WebGL2: il resto del sito non scarica mai il motore.
 */
export interface Viewer {
  /** Si risolve quando il motore è pronto; rifiuta se l'avvio fallisce. */
  readonly ready: Promise<void>;
  /** Libera il motore e tutto ciò che il viewer ha aggiunto alla pagina. Idempotente. */
  dispose(): void;
}

export async function createViewer(
  canvas: HTMLCanvasElement,
  options: ExploreOptions,
): Promise<Viewer> {
  // La sonda dei test è un chunk a parte, scaricato solo con `?test`: chi visita il sito
  // non riceve codice di test. Si carica PRIMA di avviare il motore, così quando compare
  // `data-ready` la sonda è già disponibile.
  const testProbe = options.testMode ? await import('./testProbe.ts') : undefined;

  const engine = new Engine({
    canvas,
    subsystems: [testScene()],
    deterministic: options.testMode,
  });

  // `data-ready` dopo il primo frame DISEGNATO, non al semplice evento `ready`: i test
  // (e in futuro la schermata di caricamento) aspettano che la scena si veda davvero.
  engine.events.once('rendered', () => {
    canvas.dataset.ready = '';
  });
  const removeProbe = testProbe?.installTestProbe(engine, canvas);

  return {
    ready: engine.init(),
    dispose: () => {
      removeProbe?.();
      delete canvas.dataset.ready;
      engine.dispose();
    },
  };
}
