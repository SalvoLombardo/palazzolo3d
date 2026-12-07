# Strategia di test

> Strumenti scelti in [ADR-0006](adr/0006-strumenti-di-test.md). Regola generale: **ogni nuova funzionalità arriva con i suoi test nella stessa PR**.

## Piramide dei test

```mermaid
flowchart TB
  M["Manuale su dispositivi reali<br/>(FPS, gesti, lettori di schermo) — a ogni milestone"]
  V["Regressione visiva<br/>Playwright + Docker — poche inquadrature"]
  E["End-to-end + accessibilità automatica<br/>Playwright + axe — flussi principali"]
  B["Budget e qualità<br/>peso bundle/asset, Lighthouse CI, draw call"]
  U["Unit<br/>Vitest (TS) · pytest (Python) — la maggioranza"]
  M --- V --- E --- B --- U
```

## 1. Unit test (Vitest)

**Cosa**: logica pura, senza GPU.

- conversioni di coordinate (`engine/geo`), azimut → rotazione;
- validazione dei contenuti (schemi Zod con fixture valide e non valide; `src/content/schema/place.test.ts`, M4.1);
- `content:check` (M4.1.3, `scripts/lib/content-check.test.ts`): una fixture valida (`tests/fixtures/content-check/`), poi un caso per ogni tipo di errore (campo sbagliato, sconosciuto o mancante, JSON o YAML non validi, doppioni, cartella ≠ slug, zona inesistente, luogo fuori zona, ordine o modello ripetuti, traduzione mancante, punto di interesse senza testo o sconosciuto, immagini diverse tra le lingue o mancanti, testo alternativo assente, HTML grezzo, link `javascript:`, file inattesi), ciascuno con **file e riga esatti**; più un test sui contenuti veri. Il controllo del Markdown (`markdown-safety.test.ts`) prova anche i tentativi di aggiramento: entità (`javascript&#58;`, `&#9;`), maiuscole, autolink, codice in linea e blocchi recintati, entità fuori da Unicode;
- `EventBus`, `RenderLoop` (con `requestAnimationFrame` finto), ordine di `init`/`dispose`;
- `AssetManager` con loader finti (cache, reference counting, chiamate a `dispose`);
- generatori procedurali dei segnaposto (M4.3, `src/engine/procedural/*.test.ts`): ogni pezzo chiuso verso l'esterno, riquadro uguale alle misure, determinismo, una geometria senza gruppi, parametri rifiutati; posa sul terreno piano e inclinato e `dispose` (`src/engine/world/monumentLayer.test.ts`);
- sostituzione con i modelli GLB (M4.4, loader finti in `monumentLayer.test.ts`, `ZoneManager.test.ts`, `testScene.test.ts`): segnaposto subito, modello al suo arrivo e segnaposto liberato; modello arrivato dopo lo scarico restituito alla cache; errore → segnaposto ed evento `model-failed`; prontezza che aspetta i modelli;
- `ZoneManager` (percorso simulato della camera → sequenza di eventi attesa);
- ambiente (M5.2, `environment.test.ts`, `coordinates.test.ts`): sole nella direzione data da azimut ed elevazione, gradiente del cielo (foschia sotto l'orizzonte, zenit in alto, monotono), nebbia del colore dell'orizzonte, `dispose` che libera la texture del cielo;
- punti di interesse e percorso (M4.5):
  - `PoiMarkers.test.ts`: marcatori creati e tolti, selezione, intersezione con un raggio, scala in pixel, `dispose`;
  - `poiLayer.test.ts`: posizione nel sistema del monumento girato verso l'azimut;
  - `PickingSubsystem.test.ts`: tocco, trascinamento oltre 6 px, tasto secondario, secondo dito, `pointercancel`;
  - `Engine.test.ts`: un tocco sul marcatore emette `poi:selected`, `selectPoi` non lo emette; `screenPosition`;
  - `tour.test.ts`: luoghi in ordine, inquadratura del POI per tipo, anello precedente/successivo, POI di una zona non ancora in scena, tasti `[` `]` con i modificatori delle tastiere italiane;
  - `placeTexts.test.ts`: frontmatter dei testi letto in build;
- script Node (budget, manifest degli asset, export degli schemi);
- `assets:build` (M4.4.3, `scripts/lib/optimize-model.test.ts`). Modelli costruiti nel test con glTF Transform, e un encoder KTX2 finto, quindi niente Docker. Casi coperti:
  - unione delle parti con lo stesso materiale, quantizzazione e meshopt;
  - texture di colore e di dati codificate come tali;
  - file finale accettato da glTF-Validator e riletto da glTF Transform;
  - determinismo;
  - errore del validatore sul sorgente, con il puntatore al colpevole;
  - budget di triangoli, draw call (contate dopo l'unione) e peso;
  - texture non potenza di 2 o fuori budget, troppi materiali, immagine usata come colore e come dato.

  `ktx.test.ts` verifica gli argomenti di `ktx create` e la lettura dei canali dei PNG.

**Come**: file `*.test.ts` accanto al codice o in `tests/unit/`. Le dipendenze dal browser (`requestAnimationFrame`, visibilità della pagina) sono iniettate come interfacce: i test usano versioni finte in file `*.fixture.ts` (es. `src/engine/core/frameFakes.fixture.ts`), esclusi dalla copertura e mai importati dal codice di produzione. Gli oggetti Three.js "matematici" (`Vector3`, `Matrix4`, `BufferGeometry`) funzionano in Node senza GPU e si testano normalmente.

**Soglie**: coverage minima 80% su `src/engine/core`, `src/engine/rendering`, `src/engine/camera`, `src/engine/geo`, `src/engine/assets`, `src/engine/world`, `src/content/schema`, `src/i18n` e sulla logica di `src/app/` (`explore/session.ts`, `explore/options.ts`); nessuna soglia sul codice di sola presentazione né sul cablaggio con il DOM (`boot.ts`, `viewer.ts`), verificati dagli e2e.

**Logica di `app/` senza browser**: la sessione della pagina Esplora (`src/app/explore/session.ts`) riceve come dipendenze il controllo di WebGL2, il caricamento del viewer e l'aggiornamento dello stato; i test simulano le gare (pagina chiusa durante il download o durante l'avvio del motore) con promesse risolte a mano.

## 2. End-to-end (Playwright)

**Flussi principali** (crescono con le milestone):

- la home risponde, ha `lang` corretto, il selettore lingua funziona;
- la pagina Esplora carica la scena ed emette `data-ready` (`tests/e2e/explore.spec.ts`): la home non scarica JavaScript, Esplora scarica il motore solo dopo il guscio, il canvas usa il pixel ratio reale limitato dal livello di qualità, al cambio di viewport canvas e aspetto della camera si aggiornano, uscita e rientro dalla bfcache liberano e riavviano il motore; l'**attribuzione dei dati** (M3.6.2) è nel viewport appena la scena è pronta, senza alcuna interazione, con i link "© OpenStreetMap contributors" → `openstreetmap.org/copyright` (`lang="en"` nella pagina italiana) e TINITALY → DOI, ed è assente quando la scena non c'è (senza WebGL2);
- navigazione della camera (`tests/e2e/camera.spec.ts`, M1.4): trascinamento, rotella e pan con il mouse su desktop; un dito e pizzico sul telefono emulato, con eventi touch inviati a Chromium tramite il protocollo DevTools (`Input.dispatchTouchEvent`), perché Playwright non ha un'API per i gesti a più dita; ogni gesto resta entro i limiti della scena; pulsanti delle inquadrature con salto animato e con taglio netto (`page.emulateMedia({ reducedMotion: 'reduce' })`);
- scena utilizzabile solo da tastiera (`tests/e2e/keyboard.spec.ts`, M1.5): la scena si raggiunge con Tab, frecce/`+`/`-`/W A S D muovono la camera, i tasti usati non arrivano al browser (verificato leggendo `event.defaultPrevented` da un listener sulla finestra: il solo controllo dello scroll non bastava, perché in quel layout Chrome non scorre comunque), la finestra di aiuto intrappola il focus, si chiude con `Esc` e restituisce il focus;
- pannello di debug (`tests/e2e/debug.spec.ts`, M1.7): senza `?debug` il pannello non c'è e i suoi file non vengono mai richiesti; con `?debug` mostra i contatori attesi della scena di prova (6 draw call, 2 texture, 1 modello, posizione della camera); il rendering continuo porta gli FPS sopra 10 e, spento, a scena ferma tornano a 0; uscita e rientro dalla bfcache tolgono pannello e foglio di stile e li ricreano una volta sola; axe a pannello aperto ([ADR-0009](adr/0009-pannello-di-debug.md));
- caricamento e fallback (`tests/e2e/loading.spec.ts`, M1.8): le richieste del viewer e del modello vengono trattenute (`page.route`) per fermare il caricamento a ogni passo e verificare barra, passo marcato e testo annunciato, poi l'annuncio di scena pronta; axe durante il caricamento e sul fallback; senza WebGL2 il messaggio è annunciato, il riquadro si riduce e porta alla versione testuale; senza JavaScript (`javaScriptEnabled: false`) il messaggio di `<noscript>` porta alla versione testuale e non si scarica alcuno script. Nota: `getByText` di Playwright ignora il contenuto di `<noscript>`, che quindi si cerca per ruolo;
- **scena di prova o mondo vero** (M2.4.1): i test che collaudano il motore su una geometria nota (camera, tastiera, asset compressi, memoria, pannello di debug) aprono `?test&scene=test` (`TEST_SCENE` in `tests/e2e/support/explore.ts`). Gli altri usano la scena normale, il terreno di Palazzolo;
- terreno del mondo (`tests/e2e/world.spec.ts`, M2.4.1):
  - ogni GLB elencato nel manifest viene richiesto una sola volta, dal nostro dominio e con l'impronta nell'URL;
  - da M3.6 i file di **ogni layer** di ogni zona (terreno, strade, edifici) sono richiesti una sola volta e disegnati: modelli in cache, draw call (una per layer) e triangoli corrispondono al manifest;
  - **budget di rendering** (M3.6): alla vista d'insieme e alla vista verso il nord `renderer.info.render.calls` ≤ 100 e triangoli ≤ 300 000 (`RENDER_BUDGET` in `tests/e2e/support/explore.ts`, da [performance.md](performance.md));
  - il pulsante "Verso il nord" porta la camera a guardare verso −Z;
  - **zoom estremo** (M2.4.2): bersaglio spostato sul tratto in salita di Piazza San Paolo, distanza minima, inclinazione massima, un giro completo attorno al bersaglio. La camera non scende mai sotto i 2 m dal suolo, e in qualche posizione il limite interviene davvero (distanza esattamente 2 m): il test non passa per caso;
- **punti di interesse e percorso** (M4.5, `poi.spec.ts`, mondo vero con `prefers-reduced-motion`):
  - clic (desktop) e tocco (mobile) sul marcatore, alle coordinate date dalla sonda (`pois[].screen`): POI selezionato, pulsante premuto, annuncio; un trascinamento che parte dal marcatore ruota la camera e non seleziona;
  - un pulsante POI inquadra il marcatore al centro del canvas;
  - precedente/successivo ad anello, anche con il tocco; luogo senza POI;
  - `[` e `]` con la scena a fuoco senza scorrere la pagina; `Tab` e `Invio` sui pulsanti dei POI;
  - axe sull'elenco aperto; senza WebGL2 o JavaScript l'elenco resta nascosto (`loading.spec.ts`);
  - da M4.5 il conteggio di draw call e triangoli in `world.spec.ts` include i marcatori (uno sprite, due triangoli ciascuno);
  - da M5.2 i conteggi esatti di draw call, triangoli e texture (`world.spec.ts`, `debug.spec.ts`, `assets.spec.ts`) includono lo sfondo a gradiente (`SKY_BACKGROUND` in `tests/e2e/support/explore.ts`: una draw call, 12 triangoli, due texture);
- selezione di un POI → scheda aperta → link alla pagina non-3D (M6);
- fallback senza WebGL2 → messaggio e link alla home, nessun download del motore (simulato sostituendo `getContext('webgl2')` con uno script iniziale); i contenuti alternativi completi arrivano in M1.8;
- nessun errore in console e **nessuna violazione CSP** (server locale che applica gli stessi header della produzione);
- caricamento degli asset compressi (`tests/e2e/assets.spec.ts`, M1.6): il modello di prova arriva come GLB meshopt + KTX2, il `.wasm` del decoder è servito dal nostro dominio, i worker nascono solo da `/_astro/basis-worker.<hash>.js` (mai da `blob:`), che ha la propria CSP ristretta; la pagina non ammette né `'unsafe-eval'` né `blob:` ([ADR-0008](adr/0008-caricamento-degli-asset.md));
- test di **memoria** (`tests/e2e/memory.spec.ts`, M1.6): dieci cicli carica → disegna → togli → rilascia dello stesso modello; a ogni ciclo i contatori del renderer (`renderer.info.memory`: geometrie e texture) salgono di uno e tornano esattamente ai valori iniziali. Controprova eseguita: senza `texture.dispose()` il test fallisce. Da M2.5 anche dieci andate e ritorno fra zone vicine e lontane; da M3.6 i contatori attesi sono quelli di tutti i layer delle zone lontane (`FAR_GEOMETRIES`);
- **WebKit** (progetto `e2e-webkit`, solo nel container Docker e quindi in CI): asset e memoria girano anche sul motore di Safari, che è il motore di tutti i browser su iPhone e iPad, perché la gestione della CSP dei worker dipende dal browser. Firefox è stato verificato a mano (Firefox 159, 2026-12-04): nel container non ha WebGL2;
- **draw call**: alle inquadrature di riferimento `renderer.info.render.calls` ≤ budget (da M3.6, in `world.spec.ts`);
- **modelli e segnaposto** (M4.4, `monuments.spec.ts`):
  - nella scena di prova si scarica solo il GLB che esiste, con l'impronta nell'URL; `test-pillar` mostra il modello e `test-chapel` il segnaposto;
  - nel mondo vero, finché non ci sono modelli, nessuna richiesta a `/models/` e solo segnaposto.

**Accessibilità automatica**: `@axe-core/playwright` su ogni pagina, **zero violazioni** dei criteri WCAG 2.0/2.1/2.2 A e AA rilevabili automaticamente (`tests/e2e/accessibility.spec.ts`). axe copre solo una parte dei criteri WCAG: il resto è nella checklist manuale di [accessibility.md](accessibility.md).

**Server di test con gli header di produzione**: Playwright non usa `astro preview` ma `scripts/serve-dist.ts`, un piccolo server Node senza dipendenze che serve `dist/` sulla porta **4329** applicando le regole di `public/_headers` (interpretate da `scripts/lib/headers-file.ts`, lo stesso formato che legge Cloudflare). Così CSP e header di sicurezza si verificano in locale e in CI esattamente come in produzione (`tests/e2e/security-headers.spec.ts`, incluso uno script inline iniettato che la CSP deve bloccare). `reuseExistingServer: false`: un server dimenticato acceso su quella porta non può falsare i test.

**Sonda di test**: in modalità test (`?test`; `?test=live` installa la sonda ma lascia il tempo reale, per i test che verificano proprio le animazioni) il viewer espone un oggetto `window.__palazzolo3dTest` con una fotografia dello stato del motore (`snapshot()`: viewport misurato, aspetto della camera, inquadratura corrente — posizione e bersaglio —, dimensioni interne del canvas, contatori del renderer, modelli in cache) e una sola operazione, `cycleModel(url)`, il ciclo carica/scarica del test di memoria, che lascia la scena com'era. È un chunk separato (`src/app/explore/testProbe.ts`) scaricato **solo** con `?test`: i test girano sulla build di produzione, ma chi visita il sito non riceve né esegue codice di test (verificato in `explore.spec.ts`: senza `?test` nessuna richiesta del chunk e nessuna proprietà su `window`).

## 3. Regressione visiva

Obiettivo: accorgersi automaticamente se una modifica cambia l'aspetto della scena.

- **Ambiente**: immagine Docker ufficiale di Playwright (versione fissata), Chromium con rasterizzatore software **SwiftShader** (WebGL senza GPU). Le immagini di riferimento si generano **solo** lì (`npm run test:visual:update`), mai direttamente sul Mac: GPU e driver diversi producono pixel diversi.
- **Determinismo** (modalità `?test`, opzione `deterministic` dell'`Engine`): tempo congelato (ogni frame riceve lo stesso istante, quindi `dt = 0`), `devicePixelRatio = 1`, viewport fissa (1280×720; in seguito anche 390×844), seed fisso per il procedurale e transizioni di camera istantanee (dalle milestone in cui arrivano); lo scatto avviene solo dopo l'attributo `data-ready`, che il viewer mette sul canvas dopo il **primo frame disegnato**.
- **Inquadrature**: definite nei contenuti come bookmark marcati `"visualTest": true` (2–3 per luogo + una vista d'insieme). Così, aggiungendo un luogo, si aggiungono anche le sue inquadrature di test.
- **Tolleranza: zero pixel diversi** (`maxDiffPixels: 0`, taratura di M1.3.3) **e nessuna tolleranza sul colore** (`threshold: 0`, da M5.2). La soglia predefinita di Playwright sul colore del singolo pixel (0,2) sembrava assorbire solo minime sfumature; in M5.2 ha lasciato passare il cambio di luce nella vista "nord" della scena di prova e nella schermata di caricamento: il 99,8% dei pixel ricolorato, fino a 68 livelli su 255 per canale. Con la soglia a zero tutte le viste sono identiche a ogni esecuzione (220 esecuzioni) tranne la **vista d'insieme del mondo**: da 900 m gli edifici del Corso sono pochi pixel e SwiftShader a volte copre o no un pixel sul loro bordo (da 5 a 84 pixel diversi in un terzo delle esecuzioni, già così prima di M5.2). Solo lì si ammettono 150 pixel diversi: meno dei 341 che cambiano spostando di 1 m un solido della scena di prova, e molti meno delle centinaia di migliaia che cambia una modifica di luce o colore. Motivazione: nello stesso container SwiftShader produce gli stessi pixel a ogni esecuzione (verificato con `npm run test:visual -- --repeat-each=3`: 12 esecuzioni su 12 identiche), mentre la tolleranza iniziale dello 0,1% nascondeva modifiche reali: lasciava passare un'intera riga di testo aggiunta alla home e lo spostamento di 1 m di un solido della scena di prova (341 pixel diversi su ~640 ammessi). Se in futuro un'inquadratura risultasse instabile si correggerà la causa (animazione non congelata, caricamento non atteso), non la tolleranza.
- **Test della scena**: `tests/visual/explore.spec.ts` fotografa:
  - il canvas della scena di prova in entrambe le lingue (stessa immagine di riferimento: la scena non dipende dalla lingua) e l'inquadratura del bookmark "nord";
  - da M2.4.1, il **terreno di Palazzolo**: vista d'insieme dall'alto e vista verso il nord. Un terreno ruotato, specchiato o fuori posto cambierebbe l'immagine. Da M3.6 le stesse viste mostrano anche edifici e strade: uno z-fighting tra strade e terreno, o un modello quantizzato messo in scena senza la scala del nodo, cambierebbe l'immagine;
  - da M4.3, un'immagine per ogni inquadratura `visualTest` dei luoghi (`place-<slug>-<id>.png`): i test nascono leggendo `content/places/`, con il segnaposto del monumento in vista.

  Spostare le luci della scena di prova nel sottosistema `environment` non ha cambiato un pixel delle sue immagini di riferimento. I pulsanti e l'attribuzione sovrapposti al canvas vengono nascosti prima dello scatto (`hideOverlays`) impostando `element.style` dal test: l'opzione `style` di Playwright inietterebbe un `<style>` che la CSP della pagina blocca (scoperto in M1.4).
- **Caricamento e fallback** (`tests/visual/fallback.spec.ts`, M1.8): il riquadro della scena con la schermata di caricamento (download del motore trattenuto; da M3.6 con l'attribuzione dei dati) e la pagina intera senza WebGL2: schermate rare durante lo sviluppo, quindi facili da rompere senza accorgersene.
- **Aggiornamento dei riferimenti**: solo quando il cambiamento è voluto, in un commit separato (`test: update visual baselines for …`) con le immagini prima/dopo citate nella PR. Il report HTML di Playwright mostra le differenze.
- Le immagini di riferimento delle milestone vengono copiate anche in `docs/devlog/` come documentazione visiva.

## 4. Budget e qualità della pagina

- **Script di budget** (`scripts/check-budgets.ts`, logica in `scripts/lib/budgets.ts`): peso gzip di JS e CSS caricati da ogni pagina HTML, peso dei chunk caricati a richiesta, peso totale di `dist/`, divieto di script e stili inline (romperebbero la CSP), **nessun Three.js nel JavaScript iniziale** di qualunque pagina (riconosciuto dal marcatore `__THREE__` che la libreria inserisce sempre nel suo codice: deve arrivare solo con l'import dinamico di Esplora), **moduli isolati** (`isolatedModules`, M1.7): un marcatore che deve comparire solo nei file con un certo prefisso, per esempio il pannello di debug solo in `_astro/DebugPanel.*`; la regola fallisce anche se il marcatore non compare da nessuna parte, così un'etichetta rinominata non la rende muta. Il resoconto elenca anche il peso di ogni file JavaScript, motore compreso. Soglie in `budgets.json`, derivate da [performance.md](performance.md). Fallisce la CI se superate. Da M2/M3 si aggiungono peso degli asset per zona, triangoli e texture dei GLB.
- **Lighthouse CI** (`lighthouserc.json`) sulla build statica: accessibilità = 1,0 sulle pagine non-3D, best practices ≥ 0,95, prestazioni ≥ 0,9 (bloccanti); SEO solo come avviso finché il sito non ha un dominio definitivo (gli `hreflang` richiedono URL assoluti). Sulla pagina Esplora (da M1.3) si verificano i tempi del guscio come errori bloccanti (FCP ≤ 1,8 s, LCP ≤ 2,5 s, in emulazione mobile) e accessibilità/best practices con le stesse soglie; il punteggio prestazioni complessivo è solo un avviso, perché include il parsing del motore 3D sul processore rallentato 4× dell'emulazione e su un runner senza GPU: non misura ciò che conta (il peso del motore lo controlla lo script di budget, gli FPS il protocollo su dispositivo di [performance.md](performance.md#protocollo-di-misura-su-dispositivo)). I report restano artefatti della CI: nessun caricamento su server pubblici di terzi. Ogni pagina viene misurata **3 volte** e per le soglie conta il risultato migliore (comportamento predefinito di LHCI): con una sola misura il rumore dei runner condivisi faceva oscillare il punteggio prestazioni di una pagina senza JavaScript tra 0,86 e 1 (PR #5).
- **Link della documentazione** (`scripts/check-links.ts`): ogni link relativo nei file Markdown versionati deve puntare a un file e a un'ancora esistenti.
- **Coerenza della configurazione** (`tests/unit/ci-consistency.test.ts`): versione dell'immagine Playwright della CI = versione di `@playwright/test`; tutte le Actions fissate a SHA; `.nvmrc` dentro il range `engines`; template della PR identico alla checklist di [contributing.md](contributing.md#checklist-di-self-review).

<a id="ci"></a>

## Integrazione continua (GitHub Actions)

`.github/workflows/ci.yml` gira su ogni pull request e su ogni push su `main`. I job sono indipendenti e paralleli:

| Job | Runner | Cosa verifica |
|---|---|---|
| `web` | ubuntu-24.04 | Prettier, ESLint, `content:check`, typecheck, Vitest con copertura, build, budget, link |
| `pipeline` | ubuntu-24.04 | ruff (lint e formattazione), mypy strict, pytest (con Node e `npm ci`, per la compressione meshopt di `build`); ruff e mypy anche sugli script Blender (`blender/`) |
| `e2e` | **ubuntu-24.04-arm**, container Playwright fissato per digest | e2e desktop e mobile, axe, header, **regressione visiva** |
| `lighthouse` | ubuntu-24.04 | Lighthouse CI sulle pagine statiche |
| `security` | ubuntu-24.04 | `npm audit --audit-level=high`, `pip-audit`, zizmor sui workflow |

Perché il job `e2e` gira su arm64: le immagini di riferimento visive sono generate in Docker su un Mac Apple Silicon, quindi in Linux arm64. La stessa immagine Docker su un'architettura diversa può produrre differenze di pochi pixel nel rendering dei font; usando la stessa architettura i confronti sono esatti. Se in futuro le immagini di riferimento si rigenereranno in CI, si potrà tornare a x86.

Verifica una tantum del job `security` (M0.4.3, 2026-12-04): in un progetto di prova con `lodash@4.17.20` (vulnerabilità nota di gravità alta) `npm audit --audit-level=high` termina con codice 1, quindi il job fallisce.

<a id="pipeline-python"></a>

## 5. Pipeline Python (pytest)

- **Regole degli script Blender** (M4.4.3, `pipeline/tests/test_blender_rules.py`): `blender/scripts/monument_rules.py` non dipende da Blender e pytest lo trova con `pythonpath`. Casi coperti:
  - una scena conforme non ha problemi;
  - limiti letti da `budgets.json`;
  - nome del file, unità, rotazione e scala non applicate;
  - avvisi per nomi, materiali fuori libreria, camere e luci;
  - scena senza mesh;
  - origine: troppa geometria sotto il suolo, modello sospeso, fuori asse, rivolto al contrario;
  - budget di triangoli e materiali;
  - immagini non PNG, non potenza di 2, fuori budget, nello spazio colore sbagliato.

  Gli script `bpy` non hanno test automatici: richiederebbero Blender.
- **Proiezioni** (M2.1, `pipeline/tests/test_geo.py`): vettori noti condivisi con Vitest (`tests/fixtures/geo-vectors.json`, letti anche da `src/engine/geo/coordinates.test.ts`); test di proprietà con hypothesis (andata/ritorno UTM ↔ scena entro 1 µm su ±20 km, rotazione normalizzata che porta il Nord sull'azimut, simmetria UTM attorno al meridiano centrale); ordine longitudine/latitudine. `test_world.py` verifica che l'origine di `content/world.json` sia il punto OSM registrato, convertito e arrotondato al metro.
- **Terreno nel motore** (M2.4.1, Vitest):
  - `src/engine/world/terrainLayer.test.ts`: la copia del modello va in scena senza trasformazioni; la superficie entra nella quota del suolo (gonne escluse, mesh senza indice ignorate) e ne esce al `dispose()`, senza distruggere geometrie condivise;
  - `src/engine/world/groundHeight.test.ts`: interpolazione esatta su un piano inclinato, punti fuori dal terreno, triangoli che coprono molte celle, gonne escluse, superfici sovrapposte e adiacenti, sostituzione e rimozione;
  - `CameraControlsSubsystem.test.ts`: su un pendio finto la camera viene alzata e resta rivolta al bersaglio, anche dopo zoom e rotazioni ripetuti;
  - `src/app/explore/scenes.test.ts`: legge ogni GLB versionato con **GLTFLoader di Three.js** e lo confronta con il manifest (triangoli, `extras`, scatola, normali della superficie verso l'alto). Controlla anche che Piazza San Paolo stia a −Z rispetto a Piazza del Popolo ("Nord → z < 0") e che le inquadrature rispettino i limiti e inquadrino le zone.
- **Streaming delle zone** (M2.5, Vitest ed e2e):
  - `src/engine/world/zoneStreaming.test.ts`: distanza dalla scatola; un percorso simulato della camera produce la sequenza attesa di ingressi e uscite; un'oscillazione sul confine di caricamento non produce sfarfallio; la quota della camera conta; raggi senza isteresi rifiutati; nessuna allocazione nei frame tranquilli;
  - `src/engine/world/ZoneManager.test.ts`, con un loader finto che il test fa arrivare quando vuole:
    - avvio solo con le zone iniziali in scena;
    - sequenza di eventi lungo un percorso simulato;
    - quota del suolo ritirata con la zona;
    - caricamento annullato all'arrivo e download riusato se la camera torna;
    - cinque cicli senza perdite;
    - errore all'avvio (fallisce) e durante il movimento (evento, nuovo tentativo solo al rientro);
    - chiusura con caricamenti in corso;
  - `src/app/explore/scenes.test.ts`: da ogni bookmark tutte le zone sono entro il raggio di caricamento;
  - `tests/e2e/streaming.spec.ts`: dal punto più lontano consentito il Corso e Piazza San Paolo escono di scena e tornano con la vista d'insieme; un GLB trattenuto con `page.route` mentre la camera si riallontana non entra mai in scena e la cache torna a un solo modello;
  - `tests/e2e/memory.spec.ts`: dieci andate e ritorno fra zone vicine e lontane riportano geometrie e texture della GPU ai valori iniziali (anche su WebKit).
- **Contratto del mondo** (M2.2.1): `content/world.json` è validato con il JSON Schema esportato da Zod; le regole tra più campi (zone dentro l'area, senza sovrapposizioni, id unici) usano gli stessi casi di Vitest (`tests/fixtures/world-rule-cases.json`). Lato TypeScript: `src/content/schema/world.test.ts` (file reale, schema, regole) e `scripts/lib/schemas.test.ts` (i JSON Schema versionati sono aggiornati).
- **Snapshot OSM** (M3.1.1, `test_overpass.py`, fixture **inventata** `tests/fixtures/osm/overpass-response.json` con la forma di una risposta vera: casa, chiesa con altezza, palazzo con cortile come multipoligono, strada, metadati variabili):
  - riquadro che contiene l'area di interesse;
  - query con data fissa e senza metadati di modifica;
  - normalizzazione: due risposte con gli stessi dati e metadati diversi danno gli stessi byte, idempotente, pagine d'errore e timeout rifiutati;
  - lettura: nodi, vie, multipoligoni con ruoli;
  - snapshot incoerenti rifiutati: nodi mancanti, coordinate fuori intervallo, id ripetuti, tag o membri non validi;
  - lock sul contenuto normalizzato; nuovi tentativi solo per errori passeggeri (`test_fetch.py`).
- **Edifici: impronte e altezze** (M3.2, `test_buildings.py`, impronte costruite in metri):
  - impronta valida conservata e orientata;
  - "papillon" auto-intersecante → due triangoli validi;
  - nodi ripetuti e allineati tolti;
  - cortile conservato come buco orario;
  - punta di 5 cm semplificata;
  - cortili e frammenti sotto i 2 m² scartati;
  - impronte troppo piccole o degeneri → nessun edificio;
  - andata e ritorno WGS84 ↔ UTM senza deriva;
  - tabella delle altezze: priorità `height` → piani → tipo → default, formati dei numeri, valori assurdi che passano alla regola successiva, fonte registrata.

- **Edifici: estrusione e layer** (M3.3, `test_extrusion.py`, `test_building_layer.py`):
  - suolo campionato su un piano inclinato noto (bilineare esatto) e nodi del raster dentro l'impronta;
  - base sotto il suolo in ogni vertice, avvallamento interno che abbassa la base, regola dei 2,5 m a monte;
  - per quadrato, L, cortile e due parti: solido chiuso con ogni spigolo percorso una volta per verso; volume = area × altezza delle pareti (positivo = normali verso l'esterno); normali unitarie, coerenti con il verso dei triangoli e uscenti dalle pareti;
  - indice dell'edificio su ogni vertice e indici spostati nell'unione;
  - GeoJSON letto in metri e nell'ordine del file, altezze mancanti o assurde rifiutate;
  - assegnazione alle zone per baricentro, con il lato comune a una zona sola;
  - GLB della zona riletto con il lettore indipendente di `test_gltf.py`: una mesh, `_BUILDING_ID` coerente con le posizioni, `buildingIds` nelle `extras`.

  In `test_gltf.py`: attributi per vertice dell'applicazione ed `extras` con elenchi; nomi senza `_` o con il numero di valori sbagliato rifiutati. In `test_cli.py`: `build` scrive anche `buildings/*.glb` e la fonte OSM, ed esige `extract-osm` prima. In Vitest (`scenes.test.ts`): il `GLTFLoader` del motore legge i GLB degli edifici versionati, con `_building_id` su ogni vertice e indici validi in `userData.buildingIds`; la scatola del manifest contiene terreno ed edifici.

- **Strade** (M3.5, `test_roads.py`, terreno di prova a piramide con crinali veri):
  - tabella di generi e larghezze: `width` plausibile o no, gallerie, ponti, `building_passage`, tipi sconosciuti;
  - GeoJSON in metri, esclusioni, aree pedonali come superfici, file incoerenti rifiutati;
  - nastro = linea allargata con estremità arrotondate; generi senza sovrapposizioni, con il più importante che vince;
  - **ogni vertice e ogni baricentro a +0,2 m dalla mesh del terreno**, con la quota ricalcolata qui in modo indipendente: nessun triangolo scavalca un crinale;
  - area drappeggiata = area delle superfici sul terreno, triangoli antiorari visti dall'alto, normali del terreno, colori per genere, strade fuori dal terreno ignorate;
  - GLB con una mesh, `COLOR_0` RGBA a 8 bit, posizioni quantizzate.

  In `test_gltf.py`: colori per vertice. In `test_cli.py`: `build` scrive anche `roads/*.glb` compressi. In Vitest (`scenes.test.ts`): il loader del motore legge `color` e accende `vertexColors`; la scatola della zona contiene anche le strade.
- **Quantizzazione e compressione** (M3.4):
  - `test_gltf.py`: posizioni uint16 con traslazione e scala sul nodo entro mezzo passo, normali int8 normalizzate, `byteStride` di 8 e 4 byte, `KHR_mesh_quantization` richiesta, mesh troppo grandi per il passo rifiutate, nessun cambiamento senza quantizzazione;
  - `test_building_layer.py`: le posizioni del layer (usate per la scatola) sono quelle che la GPU ricostruisce dal file;
  - `test_compression.py`: Node chiamato davvero, Node assente, script in errore e processo bloccato diventano errori leggibili; in `test_cli.py` una compressione fallita ferma `build` senza scrivere il manifest, e i GLB degli edifici pubblicati sono meshopt (il terreno no);
  - Vitest `scripts/lib/meshopt.test.ts`: compressione senza perdita (vertici, indici, trasformazione, extras identici dopo la decodifica), deterministica, estensioni richieste; `scenes.test.ts` decodifica i GLB versionati con il decoder del motore;
  - Vitest `scripts/lib/glb.test.ts` e `budgets.test.ts`: draw call e triangoli contati dal blocco JSON dei GLB, budget per zona superati e GLB illeggibili segnalati.

  In `test_osm_export.py`: altezza e fonte nelle feature, papillon riparato e segnalato, **ogni edificio versionato valido (shapely) e con altezza e fonte**.
- **GeoJSON ODbL** (M3.1.2, `test_osm_export.py`):
  - ogni edificio e strada della fixture diventa una feature con il suo `osm_id`, tag compresi;
  - anelli con la regola della mano destra e cortile dentro il bordo esterno;
  - anello spezzato in più vie, anche percorse al contrario, ricomposto;
  - edifici rotti scartati con il motivo (via aperta, anello che non si chiude, membro mancante, nessun bordo esterno, cortile fuori);
  - coordinate al centimetro; JSON valido con una feature per riga; due export con gli stessi byte e l'avviso di licenza;
  - comando `extract-osm` (snapshot assente o rotto, avvisi per gli scarti);
  - i file versionati in `pipeline/output/odbl/` hanno un `osm_id` unico per feature e la licenza.
- **Download delle fonti** (M2.2.2, `test_fetch.py`, `test_coverage.py`, `test_cli.py`): download finti (nessuna rete) per primo download con scrittura del lock, file già aggiornato, file locale corrotto, fonte cambiata (la pipeline si ferma e non lascia file), `--update-lock`, URL cambiato, download interrotto senza file parziali; copertura dell'area di interesse da parte del riquadro configurato.
- **Mesh del terreno** (M2.3.2, `test_terrain_mesh.py`): quote da funzioni analitiche campionate sulle griglie vere delle zone. Si verifica con un calcolo baricentrico indipendente da scipy che l'errore in ogni nodo stia sotto la soglia (anche su terreni casuali, con hypothesis) e che ogni nodo sia coperto. I triangoli devono coprire il rettangolo della zona senza buchi né sovrapposizioni (somma delle aree) e guardare in alto. Un piano richiede solo i nodi del bordo e ha la normale esatta. Le gonne devono essere verticali, guardare verso l'esterno e chiudere ogni spigolo di bordo. Piazza del Popolo e Corso Vittorio Emanuele, adiacenti nel mondo reale, devono avere byte per byte gli stessi spigoli e le stesse normali sul lato in comune. Stesso input, stessa mesh.
- **Raster di lavoro** (M2.3.1, `test_terrain_raster.py`): un DEM sintetico a piano inclinato in UTM 32N, campionato sulla griglia UTM 33N, deve dare in ogni nodo la quota esatta del piano (il bilineare di una funzione lineare è esatto); griglia allineata con nodi condivisi tra zone adiacenti; lettura dentro lo zip; buchi nel DEM segnalati; GeoTIFF identici byte per byte in due scritture.
- **GLB** (M2.3.3, `test_gltf.py`): ogni file è riletto con un lettore scritto nel test secondo la specifica, controllando:
  - intestazione, blocchi e allineamenti a 4 byte;
  - accessor con min/max esatti;
  - dati identici all'ingresso, materiale ed `extras`;
  - passaggio agli indici a 32 bit oltre 65 535 vertici;
  - stessi byte a ogni scrittura.

  I GLB reali sono stati verificati anche con GLTFLoader di Three.js; il test automatico con il loader arriverà con il layer del terreno (M2.4.1).
- **Manifest e `build`** (M2.3.3, `test_manifest.py`, `test_cli.py`):
  - il manifest versionato è valido e corrisponde ai suoi file (lo stesso controllo di `validate`, quindi in CI);
  - regole condivise con Vitest (`tests/fixtures/world-manifest-rule-cases.json`); percorsi che escono dalla cartella rifiutati;
  - file modificati, mancanti o orfani e origine diversa vengono segnalati;
  - con un DEM sintetico, `prepare` + `build` eseguiti due volte danno gli stessi byte in tutti i file;
  - `build --zone` lascia invariate le altre zone.

  Lato TypeScript: `src/content/schema/worldManifest.test.ts` (stesso manifest, stesse regole) e `scripts/lib/budgets.test.ts` (peso per zona).
- **Edifici**: fixture OSM minime con casi limite (cortile interno, auto-intersezione, nodi duplicati, edificio senza tag di altezza, `building:levels` non numerico) → geometrie valide, altezze e fonte attese, base sotto il terreno, mesh chiusa.
- **Strade**: buffer della larghezza attesa, quota sopra il terreno di un offset costante.
- **Determinismo**: stessa esecuzione due volte → stessi hash (per il terreno: `test_cli.py`, M2.3.3).
- I test **non** scaricano dati dalla rete: le fonti esterne sono sostituite da fixture; un test "di fumo" opzionale (`-m network`) verifica che le fonti rispondano, eseguito manualmente o in un job pianificato.

## 6. Test manuali su dispositivi

A ogni milestone, protocollo di [performance.md](performance.md#protocollo-di-misura-su-dispositivo) e checklist di [accessibility.md](accessibility.md#checklist-di-verifica-manuale). Risultati nel devlog.

## Comandi

| Comando | Cosa esegue |
|---|---|
| `npm test` | Vitest (unit) |
| `npm run test:coverage` | Vitest con soglie di copertura |
| `npm run test:e2e` | Build + Playwright e2e + axe + header (locale) |
| `npm run test:visual` | Regressione visiva in Docker |
| `npm run test:visual:update` | Rigenera le immagini di riferimento in Docker |
| `npm run check:budgets` | Script di budget sulla build (`dist/` deve esistere) |
| `npm run check:links` | Link relativi nella documentazione Markdown |
| `npm run content:check` | Validazione dei contenuti (da M4.1) |
| `npm run assets:build` | Ottimizza e valida gli export di Blender in `public/models/` (da M4.4; Docker se ci sono texture) |
| `uv run pytest` (in `pipeline/`) | Test della pipeline |
| `npm run verify` | Tutto ciò che fa la CI, in locale (prima di aprire una PR) |
