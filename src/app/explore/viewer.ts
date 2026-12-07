import {
  cameraActionForKey,
  Engine,
  loadDebugPanel,
  type DebugPanel,
  type ZoneEvent,
} from '../../engine';
import { bookmarkFor } from './bookmarks.ts';
import type { ExploreOptions } from './options.ts';
import { exploreScene } from './scenes.ts';
import { Tour, tourStepForKey } from './tour.ts';
import { connectTourView } from './tourView.ts';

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
  /** Elemento focalizzabile che riceve i tasti di navigazione (il contenitore della scena). */
  readonly keyboardTarget: HTMLElement;
  /** Dove mostrare il pannello di debug (`?debug`): il contenitore della vista. */
  readonly debugContainer: HTMLElement;
  /** L'elenco del percorso di visita, luoghi e punti di interesse (M4.5), se la pagina lo ha. */
  readonly tourRoot?: HTMLElement | undefined;
  /** La regione `role="status"` in cui annunciare luoghi e POI scelti. */
  readonly status?: HTMLElement | null | undefined;
}

export async function createViewer(
  elements: ViewerElements,
  options: ExploreOptions,
): Promise<Viewer> {
  const { canvas, bookmarkButtons, keyboardTarget, debugContainer, tourRoot, status } = elements;

  // La sonda dei test è un chunk a parte, scaricato solo con `?test`: chi visita il sito
  // non riceve codice di test. Si carica PRIMA di avviare il motore, così quando compare
  // `data-ready` la sonda è già disponibile.
  const testProbe = options.probe ? await import('./testProbe.ts') : undefined;

  // Le zone in scena, aggiornate dallo streaming (M2.5): oggi servono alla sonda dei test,
  // domani all'annuncio dei luoghi raggiunti.
  const loadedZones = new Set<string>();
  const onZoneEvent = (event: ZoneEvent): void => {
    if (event.type === 'loaded') {
      loadedZones.add(event.zoneId);
      // Un POI scelto mentre la sua zona era lontana: ora che c'è, la camera lo raggiunge.
      tour.zoneLoaded(event.zoneId);
    } else if (event.type === 'unloaded') loadedZones.delete(event.zoneId);
    // All'avvio un errore fa fallire `ready` e lo mostra la pagina; dopo, la scena resta
    // utilizzabile senza quella zona, e lo si segnala solo a chi sviluppa.
    else if (event.type === 'failed' && engine.isRunning) {
      console.warn(`Zone "${event.zoneId}" unavailable`, event.error);
    }
    // Un modello che non arriva lascia il segnaposto (M4.4): la scena resta completa.
    else if (event.type === 'model-failed') {
      console.warn(
        `Model of "${event.monumentId}" unavailable, showing its placeholder`,
        event.error,
      );
    }
  };
  // `BASE_URL` è la radice del sito decisa da Astro: il motore riceve indirizzi completi e
  // non conosce la struttura del sito.
  const scene = exploreScene(options.scene, import.meta.env.BASE_URL, onZoneEvent);
  const engine = new Engine({
    canvas,
    camera: scene.camera,
    subsystems: scene.subsystems,
    deterministic: options.deterministic,
  });

  // `data-ready` dopo il primo frame DISEGNATO, non al semplice evento `ready`: i test
  // (e in futuro la schermata di caricamento) aspettano che la scena si veda davvero.
  engine.events.once('rendered', () => {
    canvas.dataset.ready = '';
  });
  const removeProbe = testProbe?.installTestProbe(engine, canvas, () => [...loadedZones]);

  // Percorso di visita (M4.5, ADR-0020): le regole stanno in `Tour`, l'elenco della pagina in
  // `tourView`, il motore riceve solo richieste di camera e di evidenziazione.
  const tourView =
    tourRoot === undefined
      ? undefined
      : connectTourView(tourRoot, status ?? null, scene.places, {
          step: (delta) => {
            tour.step(delta);
          },
          goToPlace: (index) => {
            tour.goToPlace(index);
          },
          focusPoi: (id) => {
            tour.focusPoi(id);
          },
        });
  const tour = new Tour(scene.places, {
    goTo: (view) => {
      if (engine.isRunning) engine.goTo(view);
    },
    selectPoi: (id) => {
      if (engine.isRunning) engine.selectPoi(id);
    },
    poiPosition: (id) => engine.poiPosition(id),
    render: (state) => tourView?.render(state),
    announce: (change) => tourView?.announce(change),
  });
  // Un clic sul marcatore nella scena segue le stesse regole di un pulsante dell'elenco.
  engine.events.on('poi:selected', ({ id }) => {
    tour.focusPoi(id);
  });

  // Un solo listener per pulsante, rimosso al dispose: la pagina può essere riaperta dalla
  // bfcache e un listener rimasto attaccato comanderebbe un motore già distrutto.
  const onBookmarkClick = (event: Event): void => {
    const button = event.currentTarget as HTMLButtonElement;
    const view = bookmarkFor(scene.bookmarks, button.dataset.bookmark);
    if (view !== undefined && engine.isRunning) engine.goTo(view);
  };
  for (const button of bookmarkButtons) button.addEventListener('click', onBookmarkClick);

  // Tastiera: solo quando la scena ha il focus (WCAG 2.1.4), così le frecce continuano a
  // scorrere la pagina altrove. `preventDefault` solo per i tasti usati dalla scena.
  const onKeyDown = (event: KeyboardEvent): void => {
    const step = tourStepForKey(event);
    if (step !== undefined && engine.isRunning && scene.places.length > 0) {
      event.preventDefault();
      tour.step(step);
      return;
    }
    const action = cameraActionForKey(event);
    if (action === undefined || !engine.isRunning) return;
    event.preventDefault();
    engine.perform(action);
  };
  keyboardTarget.addEventListener('keydown', onKeyDown);

  const ready = engine.init();

  // Pannello di debug solo con `?debug`, dopo l'avvio: è un chunk a parte (ADR-0009). Se la
  // vista viene chiusa mentre il pannello si scarica, lo si chiude appena arriva.
  let debugPanel: DebugPanel | undefined;
  let disposed = false;
  // Funzione e non lettura diretta: dopo l'`await` TypeScript considererebbe `disposed` ancora
  // falso, ma nel frattempo la vista può essere stata chiusa.
  const isDisposed = (): boolean => disposed;
  const showDebugPanel = async (): Promise<void> => {
    if (isDisposed() || !engine.isRunning) return;
    try {
      const panel = await loadDebugPanel(engine, debugContainer);
      if (isDisposed()) panel.dispose();
      else debugPanel = panel;
    } catch (error) {
      // Un pannello di debug che non parte non deve fermare la scena.
      console.warn('Debug panel unavailable', error);
    }
  };
  // Se l'avvio fallisce, l'errore lo gestisce chi usa il viewer (`ready`): qui niente pannello.
  if (options.debug) ready.then(showDebugPanel, () => undefined);

  return {
    ready,
    dispose: () => {
      disposed = true;
      debugPanel?.dispose();
      debugPanel = undefined;
      for (const button of bookmarkButtons) button.removeEventListener('click', onBookmarkClick);
      keyboardTarget.removeEventListener('keydown', onKeyDown);
      tourView?.dispose();
      removeProbe?.();
      delete canvas.dataset.ready;
      engine.dispose();
    },
  };
}
