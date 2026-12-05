import type { ExploreState, LoadingStep } from './session.ts';

/**
 * Funzioni come proprietà, non metodi: non usano `this`, quindi si possono passare
 * direttamente come callback alla sessione (`setState: status.setState`).
 */
export interface StatusView {
  readonly setState: (state: ExploreState) => void;
  readonly setStep: (step: LoadingStep) => void;
}

export interface StatusElements {
  /** Contenitore della scena: riceve `data-state` e contiene i messaggi. */
  readonly container: HTMLElement;
  /** Elemento che entra nell'ordine di tabulazione solo a scena pronta. */
  readonly keyboardTarget: HTMLElement;
}

/**
 * Mostra lo stato della pagina Esplora e lo annuncia ai lettori di schermo (M1.8).
 *
 * Tutti i testi sono già nell'HTML, tradotti in build: qui si sceglie solo quale mostrare e
 * lo si copia nella regione `role="status"` con `textContent` (mai HTML). Annunciare lo
 * stesso testo che si vede garantisce che chi guarda e chi ascolta ricevano la stessa
 * informazione.
 */
export function createStatusView({ container, keyboardTarget }: StatusElements): StatusView {
  const status = container.querySelector<HTMLElement>('[data-viewer-status]');
  const progress = container.querySelector<HTMLProgressElement>('[data-loading-progress]');
  const steps = [...container.querySelectorAll<HTMLElement>('[data-loading-step]')];

  const announce = (text: string | null | undefined): void => {
    if (status) status.textContent = text?.replace(/\s+/g, ' ').trim() ?? '';
  };

  return {
    setState: (state) => {
      container.dataset.state = state;
      // La scena entra nell'ordine di tabulazione solo quando risponde ai tasti.
      keyboardTarget.tabIndex = state === 'ready' ? 0 : -1;
      let visible: HTMLElement | undefined;
      for (const message of container.querySelectorAll<HTMLElement>('[data-viewer-message]')) {
        message.hidden = message.dataset.viewerMessage !== state;
        if (!message.hidden) visible = message;
      }
      // Durante il caricamento si annunciano i singoli passi (`setStep`), non il titolo.
      if (state === 'ready') announce(status?.dataset.readyText);
      else if (state !== 'loading') announce(visible?.textContent);
    },
    setStep: (step) => {
      const index = steps.findIndex((element) => element.dataset.loadingStep === step);
      if (index === -1) return;
      steps.forEach((element, position) => {
        if (position === index) element.setAttribute('aria-current', 'step');
        else element.removeAttribute('aria-current');
      });
      if (progress) {
        progress.max = steps.length;
        // Valore = passi già completati: durante il primo passo la barra è vuota.
        progress.value = index;
      }
      announce(steps[index]?.textContent);
    },
  };
}
