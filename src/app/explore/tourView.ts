import type { TourActions, TourPlace, TourState } from './tour.ts';

/**
 * L'elenco del percorso nella pagina (M4.5.2, M4.5.3): il **DOM parallelo** alla scena
 * (architecture.md §10, docs/accessibility.md).
 *
 * L'HTML arriva già completo dalla build (pagina Esplora): un pulsante per ogni luogo, i
 * pulsanti "precedente" e "successivo", e per ogni luogo l'elenco dei suoi punti di interesse
 * come pulsanti veri, con il testo tradotto. Qui si collega l'elenco al percorso:
 *
 * - i clic diventano richieste al percorso (`TourRequests`);
 * - lo stato del percorso diventa attributi: `aria-current="step"` sul luogo corrente,
 *   `aria-pressed` sul POI scelto, `hidden` sugli elenchi degli altri luoghi;
 * - i cambi si annunciano nella regione di stato, con il testo che si vede sui pulsanti.
 *
 * Solo `textContent` e attributi: nessun HTML costruito qui (docs/security.md).
 */
export interface TourRequests {
  readonly step: (delta: 1 | -1) => void;
  readonly goToPlace: (index: number) => void;
  readonly focusPoi: (id: string) => void;
}

export interface TourView {
  readonly render: TourActions['render'];
  readonly announce: TourActions['announce'];
  /** Toglie i listener: la pagina può tornare dalla bfcache con un motore nuovo. */
  readonly dispose: () => void;
}

export function connectTourView(
  root: HTMLElement,
  status: HTMLElement | null,
  places: readonly TourPlace[],
  requests: TourRequests,
): TourView {
  // La scena di prova non ha luoghi: l'elenco non avrebbe niente da fare.
  root.hidden = places.length === 0;
  const stepButtons = [...root.querySelectorAll<HTMLButtonElement>('button[data-tour-step]')];
  const placeButtons = [...root.querySelectorAll<HTMLButtonElement>('button[data-place]')];
  const poiButtons = [...root.querySelectorAll<HTMLButtonElement>('button[data-poi]')];
  const poiLists = [...root.querySelectorAll<HTMLElement>('[data-place-pois]')];
  const hint = root.querySelector<HTMLElement>('[data-tour-hint]');

  const onStep = (event: Event): void => {
    const button = event.currentTarget as HTMLButtonElement;
    requests.step(button.dataset.tourStep === 'previous' ? -1 : 1);
  };
  const onPlace = (event: Event): void => {
    const slug = (event.currentTarget as HTMLButtonElement).dataset.place;
    const index = places.findIndex((place) => place.slug === slug);
    if (index !== -1) requests.goToPlace(index);
  };
  const onPoi = (event: Event): void => {
    const id = (event.currentTarget as HTMLButtonElement).dataset.poi;
    if (id !== undefined) requests.focusPoi(id);
  };
  const listeners: readonly [readonly HTMLButtonElement[], (event: Event) => void][] = [
    [stepButtons, onStep],
    [placeButtons, onPlace],
    [poiButtons, onPoi],
  ];
  for (const [buttons, listener] of listeners) {
    for (const button of buttons) button.addEventListener('click', listener);
  }

  const say = (label: string | undefined, button: HTMLElement | undefined): void => {
    const name = button?.textContent.replace(/\s+/g, ' ').trim();
    if (status === null || name === undefined) return;
    status.textContent = `${label ?? ''} ${name}`.trim();
  };

  return {
    render: (state: TourState) => {
      const slug = state.place === undefined ? undefined : places[state.place]?.slug;
      for (const button of placeButtons) {
        if (button.dataset.place === slug) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
      }
      for (const list of poiLists) list.hidden = list.dataset.placePois !== slug;
      if (hint) hint.hidden = slug !== undefined;
      for (const button of poiButtons) {
        button.setAttribute('aria-pressed', String(button.dataset.poi === state.poi));
      }
    },
    announce: (change) => {
      if ('place' in change) {
        say(
          root.dataset.placeLabel,
          placeButtons.find((button) => button.dataset.place === change.place),
        );
      } else {
        say(
          root.dataset.poiLabel,
          poiButtons.find((button) => button.dataset.poi === change.poi),
        );
      }
    },
    dispose: () => {
      for (const [buttons, listener] of listeners) {
        for (const button of buttons) button.removeEventListener('click', listener);
      }
    },
  };
}
