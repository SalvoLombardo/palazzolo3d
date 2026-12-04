import { Engine, TEST_SCENE_CAMERA, testScene } from '../../engine';
import { bookmarkFor } from './bookmarks.ts';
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

/** Gli elementi della pagina che il viewer usa. */
export interface ViewerElements {
  readonly canvas: HTMLCanvasElement;
  /** Pulsanti con `data-bookmark="<id>"`: portano la camera all'inquadratura indicata. */
  readonly bookmarkButtons: readonly HTMLButtonElement[];
}

export async function createViewer(
  elements: ViewerElements,
  options: ExploreOptions,
): Promise<Viewer> {
  const { canvas, bookmarkButtons } = elements;

  // La sonda dei test è un chunk a parte, scaricato solo con `?test`: chi visita il sito
  // non riceve codice di test. Si carica PRIMA di avviare il motore, così quando compare
  // `data-ready` la sonda è già disponibile.
  const testProbe = options.probe ? await import('./testProbe.ts') : undefined;

  const engine = new Engine({
    canvas,
    camera: TEST_SCENE_CAMERA,
    subsystems: [testScene()],
    deterministic: options.deterministic,
  });

  // `data-ready` dopo il primo frame DISEGNATO, non al semplice evento `ready`: i test
  // (e in futuro la schermata di caricamento) aspettano che la scena si veda davvero.
  engine.events.once('rendered', () => {
    canvas.dataset.ready = '';
  });
  const removeProbe = testProbe?.installTestProbe(engine, canvas);

  // Un solo listener per pulsante, rimosso al dispose: la pagina può essere riaperta dalla
  // bfcache e un listener rimasto attaccato comanderebbe un motore già distrutto.
  const onBookmarkClick = (event: Event): void => {
    const button = event.currentTarget as HTMLButtonElement;
    const view = bookmarkFor(button.dataset.bookmark);
    if (view !== undefined && engine.isRunning) engine.goTo(view);
  };
  for (const button of bookmarkButtons) button.addEventListener('click', onBookmarkClick);

  return {
    ready: engine.init(),
    dispose: () => {
      for (const button of bookmarkButtons) button.removeEventListener('click', onBookmarkClick);
      removeProbe?.();
      delete canvas.dataset.ready;
      engine.dispose();
    },
  };
}
