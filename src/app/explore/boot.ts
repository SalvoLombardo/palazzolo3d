import { setupHelpDialog } from './help.ts';
import { parseExploreOptions } from './options.ts';
import { ExploreSession } from './session.ts';
import { createStatusView } from './status.ts';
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
 * - la finestra di aiuto con i comandi (`help.ts`), attiva per tutta la vita della pagina:
 *   i suoi listener spariscono con la pagina stessa, non serve un `dispose`;
 * - `data-state` sul contenitore, il messaggio corrispondente e i passi del caricamento,
 *   annunciati ai lettori di schermo (`status.ts`);
 * - chiusura su `pagehide` e riapertura su `pageshow` se la pagina torna dalla cache
 *   avanti/indietro del browser (bfcache): una pagina in cache non deve tenere occupata
 *   la GPU.
 */
function boot(): void {
  const container = document.querySelector<HTMLElement>('[data-viewer]');
  const canvas = container?.querySelector<HTMLCanvasElement>('canvas[data-viewer-canvas]');
  const keyboardTarget = container?.querySelector<HTMLElement>('[data-viewer-scene]');
  if (!container || !canvas || !keyboardTarget) return;

  // La finestra di aiuto vive per tutta la vita della pagina, indipendente dal motore.
  const dialog = document.querySelector<HTMLDialogElement>('dialog[data-help-dialog]');
  const closeButton = dialog?.querySelector<HTMLElement>('[data-help-close]');
  if (dialog && closeButton) {
    setupHelpDialog({
      dialog,
      closeButton,
      keyTarget: keyboardTarget,
      openButtons: [...document.querySelectorAll<HTMLElement>('[data-help-open]')],
    });
  }

  const options = parseExploreOptions(window.location.search);

  const status = createStatusView({ container, keyboardTarget });

  let session: ExploreSession | undefined;
  const open = (): void => {
    session = new ExploreSession({
      isSupported: () => supportsWebGL2(document),
      loadViewer: async () => {
        const { createViewer } = await import('./viewer.ts');
        const bookmarkButtons = [
          ...container.querySelectorAll<HTMLButtonElement>('button[data-bookmark]'),
        ];
        return createViewer(
          {
            canvas,
            bookmarkButtons,
            keyboardTarget,
            debugContainer: container,
            tourRoot: document.querySelector<HTMLElement>('[data-tour]') ?? undefined,
            status: container.querySelector<HTMLElement>('[data-viewer-status]'),
          },
          options,
        );
      },
      setState: status.setState,
      reportProgress: status.setStep,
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
