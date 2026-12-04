import { parseExploreOptions } from './options.ts';
import { ExploreSession, type ExploreState } from './session.ts';
import { supportsWebGL2 } from './webgl.ts';

/**
 * Punto d'ingresso della pagina Esplora, incluso dallo `<script>` della pagina.
 *
 * È il JavaScript INIZIALE della pagina e deve restare minuscolo (budget: 30 KB gzip,
 * docs/performance.md): per questo non importa nulla del motore. Il viewer, e con lui
 * Three.js, arriva con `import()` dinamico: il bundler lo mette in un file separato che
 * il browser scarica solo qui e solo se serve.
 *
 * Collega la sessione al DOM:
 * - `data-state` sul contenitore e i messaggi corrispondenti (gli altri restano `hidden`);
 * - chiusura su `pagehide` e riapertura su `pageshow` se la pagina torna dalla cache
 *   avanti/indietro del browser (bfcache): una pagina in cache non deve tenere occupata
 *   la GPU.
 */
function boot(): void {
  const container = document.querySelector<HTMLElement>('[data-viewer]');
  const canvas = container?.querySelector<HTMLCanvasElement>('canvas[data-viewer-canvas]');
  if (!container || !canvas) return;

  const options = parseExploreOptions(window.location.search);

  const setState = (state: ExploreState): void => {
    container.dataset.state = state;
    for (const message of container.querySelectorAll<HTMLElement>('[data-viewer-message]')) {
      message.hidden = message.dataset.viewerMessage !== state;
    }
  };

  let session: ExploreSession | undefined;
  const open = (): void => {
    session = new ExploreSession({
      isSupported: () => supportsWebGL2(document),
      loadViewer: async () => {
        const { createViewer } = await import('./viewer.ts');
        const bookmarkButtons = [
          ...container.querySelectorAll<HTMLButtonElement>('button[data-bookmark]'),
        ];
        return createViewer({ canvas, bookmarkButtons }, options);
      },
      setState,
      reportError: (error) => {
        console.error('Unable to start the 3D viewer', error);
      },
    });
    void session.start();
  };

  window.addEventListener('pagehide', () => {
    session?.close();
    session = undefined;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && session === undefined) open();
  });
  open();
}

boot();
