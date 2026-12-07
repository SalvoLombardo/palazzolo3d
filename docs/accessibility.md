# Accessibilità

> Ricerca di riferimento: [best-practices §7](research/best-practices.md#7-accessibilità-per-la-pa-italiana).

## Requisiti

| Requisito | Livello | Fonte |
|---|---|---|
| **WCAG 2.1 livello AA** | Obbligatorio | Legge 4/2004, Linee guida AgID, EN 301 549 v3.2.1 |
| Criteri aggiunti in **WCAG 2.2 AA** (2.4.11 focus non oscurato, 2.5.7 movimenti di trascinamento, 2.5.8 dimensione minima dei target, 3.2.6 aiuto coerente, 3.3.7 inserimento ridondante, 3.3.8 autenticazione accessibile) | Adottati da subito | EN 301 549 v4.1.1 (in fase di recepimento), ISO/IEC 40500:2025 |
| **Dichiarazione di accessibilità** su modello AgID con meccanismo di feedback | Obbligatoria per il prodotto; bozza nella demo (M8) | Linee guida AgID, Allegato 1 |
| Coerenza con le Linee guida di design della PA (Designers Italia) | Raccomandato | AgID, art. 53 CAD |

Nota: sarà il Comune (o il soggetto erogatore) a pubblicare la dichiarazione ufficiale; noi forniamo il prodotto conforme e la bozza compilata.

## Strategia: due canali equivalenti

1. **Pagine HTML (canale primario e completo)**: ogni luogo ha una pagina con testi, immagini con testo alternativo, elenco dei punti di interesse, pianta statica descritta. Tutto ciò che si può scoprire nella scena 3D è qui. Queste pagine devono essere pienamente conformi.
2. **Scena 3D (canale aggiuntivo)**: resa il più accessibile possibile, ma non è l'unico modo di accedere a nessuna informazione. Questo è ciò che rende sostenibile la conformità: un canvas 3D non può essere reso equivalente per una persona cieca, mentre il contenuto sì.

## Scelte per la scena 3D

| Area | Scelta |
|---|---|
| **Semantica del canvas** | Contenitore del canvas focalizzabile (`tabindex="0"` solo a scena pronta) con `role="group"`, `aria-label` descrittivo che cambia con il luogo corrente (es. "Vista 3D di Piazza del Popolo con la Chiesa di San Sebastiano") e `aria-describedby` verso le istruzioni d'uso; niente `role="application"`, che toglierebbe all'utente i comandi abituali del lettore di schermo. In M1.3 era `role="img"`; da M1.5 la scena riceve i tasti di navigazione, quindi è un elemento interattivo (`src/pages/[lang]/[explore].astro`) |
| **DOM parallelo** | Elenco dei POI del luogo corrente come veri `<button>` in una regione etichettata ("Punti di interesse"); Invio su un pulsante sposta la camera sul POI e lo evidenzia nella scena; la scheda arriverà con M6. Implementato in M4.5 (sezione "Percorso di visita" sotto la scena, nell'ordine di lettura): pulsanti "Luogo precedente" e "Luogo successivo" (ad anello, mai disattivati mentre hanno il focus), elenco ordinato dei luoghi con `aria-current="step"` sul luogo corrente, POI con `aria-pressed`. Un tocco sul marcatore nella scena porta allo stesso stato. Il POI scelto si distingue nella scena per colore **e** dimensione, nell'elenco per sfondo, bordo e grassetto (WCAG 1.4.1). Nascosto finché la scena non è pronta e senza WebGL2 o JavaScript: lì la versione testuale dice già tutto (`tests/e2e/poi.spec.ts`, con axe a elenco aperto) |
| **Tastiera** | Tutte le funzioni utilizzabili da tastiera; scorciatoie documentate in una finestra di aiuto; nessuna trappola del focus (tranne nei dialog modali, con `Esc`). Implementato in M1.5: frecce ruotano, Maiusc + frecce o W A S D spostano, `+`/`−` zoom, `?` apre l'aiuto; da M4.5 `[` e `]` cambiano luogo (accettati con Option o AltGr, necessari sulle tastiere italiane, mai con Cmd o con Ctrl da solo); le scorciatoie valgono **solo con la scena a fuoco** (WCAG 2.1.4) e mai con Ctrl/Alt/Cmd; i tasti usati non arrivano al browser (`preventDefault`), gli altri sì. Finestra di aiuto con `<dialog>` nativo modale: resto della pagina inerte, `Esc` chiude, il focus torna a chi l'ha aperta (`tests/e2e/keyboard.spec.ts`, con axe a finestra aperta) |
| **Focus visibile** | Contorno ad alto contrasto su tutti gli elementi interattivi; mai nascosto dall'overlay (WCAG 2.4.11) |
| **Annunci** | Live region `polite` per: scena pronta, luogo raggiunto ("Luogo: …"), POI selezionato ("Punto di interesse: …"), errori di caricamento. Il testo degli annunci è quello dei pulsanti, già tradotto nell'HTML |
| **Movimento** | `prefers-reduced-motion`: transizioni di camera sostituite da tagli netti e niente inerzia dopo i gesti (M1.4, verificato in `tests/e2e/camera.spec.ts`), nessuna animazione decorativa; nessun lampeggiamento (> 3 volte al secondo vietato). Ogni gesto interrompe subito una transizione in corso |
| **Gesti** | Ogni gesto multi-dito o di trascinamento ha un'alternativa con pulsanti a singolo tocco (zoom +/−, rotazione, "centra") — WCAG 2.5.1 e 2.5.7 |
| **Target** | Pulsanti ≥ 44×44 px su touch (supera il minimo 24×24 di WCAG 2.5.8) |
| **Contrasto** | Testo ≥ 4,5:1, componenti UI ≥ 3:1; le etichette sopra la scena hanno sempre uno sfondo opaco (anche l'attribuzione dei dati, M3.6.2: i suoi link stanno in una frase, eccezione "inline" di WCAG 2.5.8) |
| **Zoom e reflow** | L'overlay funziona a zoom 200% e con reflow a 320 px CSS di larghezza (WCAG 1.4.10) |
| **Caricamento** | `<progress>` nativo (ruolo `progressbar` e valori già esposti) con l'elenco dei passi e il passo in corso marcato da `aria-current="step"`; ogni passo, la scena pronta e gli errori sono annunciati da una regione `role="status"` presente fin dall'inizio (M1.8, `tests/e2e/loading.spec.ts`); messaggio alternativo se il caricamento fallisce, con link alla versione testuale |
| **Fallback** | Senza WebGL2, senza JavaScript, dopo un errore o su scelta dell'utente (link "Leggi la versione testuale" in cima alla pagina), si arriva ai contenuti equivalenti in un clic (M1.8). Senza scena il riquadro si riduce al messaggio e le istruzioni per muoversi spariscono |
| **Lingua** | `lang` corretto su ogni pagina e sui frammenti in altra lingua (es. "© OpenStreetMap contributors", in inglese anche nella pagina italiana, con `lang="en"`, M3.6.2) |
| **Audio futuro** | Audioguide sempre con trascrizione; nessuna riproduzione automatica |

## Interfaccia e contenuti

- Font: **Titillium Web** (design system PA), dimensione base ≥ 16 px, interlinea ≥ 1,5.
- Struttura con landmark (`header`, `nav`, `main`, `footer`), titoli gerarchici, link "Salta al contenuto".
- Immagini: `alt` obbligatorio (validato in `content:check`); immagini decorative con `alt=""`.
- Linguaggio chiaro; termini tecnici di architettura spiegati (glossario per i visitatori, prodotto completo).
- Link con testo significativo (niente "clicca qui").

## Verifica

### Automatica (CI)

- axe-core su tutte le pagine (Playwright), zero violazioni WCAG A/AA rilevabili.
- Lighthouse accessibilità ≥ 0,95 (pagine non-3D: 1,0).
- `content:check`: alt delle immagini, lingue complete.
- Lint: regole per JSX/HTML accessibile dove applicabili (`eslint-plugin-astro` + regole a11y).

<a id="checklist-di-verifica-manuale"></a>

### Checklist di verifica manuale

A ogni milestone da M4 e in modo completo in M7:

- [ ] Navigazione completa da sola tastiera (pagine e scena), ordine del focus logico, focus sempre visibile.
- [ ] Lettore di schermo: **NVDA + Firefox/Chrome** su Windows, **VoiceOver + Safari** su macOS e iOS, **TalkBack** su Android: pagine dei luoghi, home, pagina Esplora (annunci, elenco POI, schede).
- [ ] Zoom 200% e reflow a 320 px.
- [ ] `prefers-reduced-motion` attivo: nessuna animazione di camera.
- [ ] Contrasto verificato (anche sopra la scena).
- [ ] Modalità contrasto elevato di Windows / colori forzati.
- [ ] Utilizzo con una sola mano su telefono; target ampi.
- [ ] Tutti i criteri WCAG 2.1 AA della lista di autovalutazione AgID esaminati e annotati.

Quando possibile, coinvolgere persone con disabilità nei test (es. tramite associazioni locali): da proporre allo studio per il prodotto completo.
