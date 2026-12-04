/**
 * Finestra di aiuto con i comandi della scena (M1.5.2).
 *
 * Usa l'elemento nativo `<dialog>` aperto con `showModal()`, che offre gratis ciò che a
 * mano è facile sbagliare: il resto della pagina diventa inerte (né clic né Tab ci
 * arrivano: è la "trappola del focus" richiesta per le finestre modali), `Esc` chiude,
 * il ruolo e lo stato modale sono comunicati ai lettori di schermo.
 *
 * Qui resta solo il collegamento: pulsanti che aprono e chiudono, il tasto `?` sulla scena
 * e il ritorno del focus all'elemento da cui si era partiti, così chi usa la tastiera non
 * perde il segno.
 *
 * Non dipende dal motore: la finestra funziona anche mentre la scena si sta caricando.
 */
export interface HelpDialogElements {
  readonly dialog: HTMLDialogElement;
  readonly openButtons: readonly HTMLElement[];
  readonly closeButton: HTMLElement;
  /** Elemento su cui il tasto `?` apre la finestra (la scena con il focus). */
  readonly keyTarget: HTMLElement;
}

/** Collega la finestra; restituisce la funzione che rimuove tutti i listener. */
export function setupHelpDialog(elements: HelpDialogElements): () => void {
  const { dialog, openButtons, closeButton, keyTarget } = elements;
  let returnFocusTo: HTMLElement | undefined;

  const open = (opener: HTMLElement): void => {
    if (dialog.open) return;
    returnFocusTo = opener;
    dialog.showModal();
  };
  const onOpenClick = (event: Event): void => {
    open(event.currentTarget as HTMLElement);
  };
  const onCloseClick = (): void => {
    dialog.close();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      open(keyTarget);
    }
  };
  // `close` arriva sia dal pulsante sia da `Esc`: in entrambi i casi il focus torna indietro.
  const onClose = (): void => {
    returnFocusTo?.focus();
    returnFocusTo = undefined;
  };

  for (const button of openButtons) button.addEventListener('click', onOpenClick);
  closeButton.addEventListener('click', onCloseClick);
  keyTarget.addEventListener('keydown', onKeyDown);
  dialog.addEventListener('close', onClose);

  return () => {
    for (const button of openButtons) button.removeEventListener('click', onOpenClick);
    closeButton.removeEventListener('click', onCloseClick);
    keyTarget.removeEventListener('keydown', onKeyDown);
    dialog.removeEventListener('close', onClose);
  };
}
