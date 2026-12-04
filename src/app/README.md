# `src/app/` — il collante tra contenuti e motore

Qui vive il codice che sa **sia** cosa sono i luoghi di Palazzolo **sia** come si usa il motore:

- legge i contenuti già validati e li traduce nei tipi di input del motore;
- crea l'`Engine` nella pagina "Esplora" e lo distrugge quando non serve più;
- gestisce l'overlay HTML sopra la scena (schede dei punti di interesse, pulsanti, aiuto, annunci per i lettori di schermo);
- collega URL e stato della scena (es. link diretto a un luogo).

## Regole

- Usa il motore solo tramite la sua API pubblica (`import { … } from '../engine'`), mai i moduli interni.
- Inserisce testo nel DOM con `textContent` / `createElement`: `innerHTML` è vietato dal lint.

Primo codice previsto in M1.3 (bootstrap del viewer).
