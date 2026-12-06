# `src/app/` — il collante tra contenuti e motore

Qui vive il codice che sa **sia** cosa sono i luoghi di Palazzolo **sia** come si usa il motore:

- legge i contenuti già validati e li traduce nei tipi di input del motore;
- crea l'`Engine` nella pagina "Esplora" e lo distrugge quando non serve più;
- gestisce l'overlay HTML sopra la scena (schede dei punti di interesse, pulsanti, aiuto, annunci per i lettori di schermo);
- collega URL e stato della scena (es. link diretto a un luogo).

## Regole

- Usa il motore solo tramite la sua API pubblica (`import { … } from '../engine'`), mai i moduli interni.
- Inserisce testo nel DOM con `textContent` / `createElement`: `innerHTML` è vietato dal lint.

## Contenuto

- [`explore/`](explore/) (M1.3) — pagina Esplora:
  - `boot.ts`: JavaScript iniziale della pagina, minuscolo e senza motore; collega la sessione al DOM (`data-state`, messaggi, `pagehide`/`pageshow`);
  - `webgl.ts`: controllo del supporto WebGL2 prima di scaricare il motore;
  - `session.ts`: ciclo di vita della vista, passi del caricamento e gestione delle gare tra caricamento e chiusura (testato con dipendenze finte);
  - `status.ts`: mostra stato e passo del caricamento e li annuncia nella regione `role="status"` (testi presi dall'HTML, mai costruiti in JavaScript);
  - `viewer.ts`: crea l'`Engine` sulla scena scelta e collega pulsanti e tastiera; caricato con import dinamico (con lui arriva Three.js);
  - `scenes.ts` (M2.4.1): cosa mostrare. Il mondo vero (ambiente + terreno delle zone, elencate dal manifest del mondo importato nel chunk, con URL `BASE_URL` + `world/…?v=<impronta>`) con le sue inquadrature e i limiti della camera; con `?scene=test` la scena di prova del motore. Il motore non conosce gli indirizzi del sito;
  - `options.ts`: opzioni lette dall'URL (`?test`, `?test=live`, `?debug`, `?scene=test`);
  - `help.ts`: finestra di aiuto con i comandi (`<dialog>` modale nativo, tasto `?`, ritorno del focus);
  - `bookmarks.ts`: collega i pulsanti `data-bookmark` alle inquadrature della scena (solo chiavi note);
  - con `?debug`, a scena pronta `viewer.ts` chiama `loadDebugPanel` del motore (pannello e CSS scaricati solo allora, ADR-0009) e lo distrugge insieme al motore;
  - `testProbe.ts`: sonda per gli e2e (stato del motore, contatori della GPU, ciclo carica/scarica del test di memoria), scaricata solo con `?test`.
