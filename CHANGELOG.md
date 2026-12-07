# Changelog

Tutte le modifiche rilevanti del progetto sono documentate in questo file.

Il formato segue [Keep a Changelog](https://keepachangelog.com/it/1.1.0/) e il progetto adotta il [Semantic Versioning](https://semver.org/lang/it/). Ogni milestone della [roadmap](docs/roadmap.md) si chiude con un tag `v0.N.0`.

## [Unreleased]

### Aggiunto

- Luce, cielo e nebbia (M5.2, [ADR-0021](docs/adr/0021-luce-cielo-e-nebbia.md)):
  - sole del mattino d'estate (21 giugno, 8:00 ora solare: azimut 87°, elevazione 37°), scelto dal proprietario: prendono luce entrambe le facciate;
  - cielo a gradiente che segue la camera (texture equirettangolare disegnata in codice) e nebbia lineare del colore dell'orizzonte: nella vista d'insieme le zone non si staccano più sul cielo;
  - il motore riceve i valori dall'app (`EnvironmentSettings`, valori in `src/app/explore/atmosphere.ts`); nuova funzione `skyDirection` (azimut ed elevazione → direzione in scena).
- Guida di stile visiva in bozza (M5.1, `docs/art-direction.md`): principi, ora del giorno compatibile con la geografia di Palazzolo, palette con stato e punto d'uso di ogni colore, contrasto dei marcatori sui colori della scena, materiali condivisi, livello di dettaglio, foto di riferimento da raccogliere.

### Modificato

- Test visivi senza tolleranza sul colore dei pixel: la soglia predefinita di Playwright (0,2) lasciava passare un cambio di luce sul 99,8% dei pixel; un'unica eccezione misurata (150 pixel) per la vista d'insieme. Immagini di riferimento rigenerate con la nuova luce.
- I marcatori dei POI non ricevono la nebbia.

## [0.5.0] - 2026-12-07

Milestone M4 — Luoghi e punti di interesse: contenuti dei luoghi validati con `content:check`, i tre luoghi del centro storico, segnaposto procedurali delle chiese sostituibili da modelli GLB ottimizzati con `assets:build`, punti di interesse selezionabili nella scena e dall'elenco del percorso di visita.

### Aggiunto

- Schemi dei contenuti dei luoghi (M4.1, [ADR-0017](docs/adr/0017-modello-dei-contenuti-dei-luoghi.md)):
  - `PlaceSchema` (posizione UTM, monumento con segnaposto `church-baroque`, inquadrature in coordinate di scena, punti di interesse sul monumento o sulla mappa) e `PlaceTextSchema` (frontmatter dei testi per lingua, con testi dei punti di interesse e immagini con testo alternativo obbligatorio);
  - JSON Schema esportati `place.schema.json` e `place-text.schema.json`.
- `npm run content:check` (M4.1.3), in `verify` e in CI, stampa ogni problema come `file:riga: messaggio`. Controlla:
  - schemi, riferimenti tra file, traduzioni complete, immagini presenti;
  - niente HTML grezzo né link pericolosi nel Markdown;
  - niente file inattesi.
- Dati dei tre luoghi (M4.2): `content/places/` con San Sebastiano, Corso Vittorio Emanuele e San Paolo.
  - Posizioni ed edifici da OSM, azimut delle facciate ricavati dalle impronte, quote dal DEM.
  - Inquadrature d'arrivo marcate per i test visivi; punti di interesse sui monumenti; testi brevi in italiano e inglese.
  - Le misure non disponibili nelle fonti sono stime, elencate in `content/README.md`.
  - Nuovo campo `monument.osm`: l'edificio OSM che il monumento sostituisce.
- Dipendenza di sviluppo `yaml` 2.9.1 (ISC, già presente tramite Astro): frontmatter e righe degli errori.
- Segnaposto procedurali dei monumenti (M4.3, [ADR-0018](docs/adr/0018-segnaposto-procedurali-dei-monumenti.md)):
  - generatore `church-baroque` nel motore (`src/engine/procedural/`): facciata a ordini con cornici, timpano o torre centrale, navata a capanna, campanile laterale, cupola facoltativa; una geometria e una draw call per monumento;
  - i monumenti dei luoghi vanno in scena con la loro zona, sul terreno all'ancoraggio, girati verso l'azimut della facciata, con una fondazione fino al punto più basso sotto l'impronta;
  - `modelYaw`: rotazione per i modelli che guardano verso +Z, come i glTF;
  - test visivi generati dalle inquadrature `visualTest` dei luoghi.
- Sostituzione dei segnaposto con modelli GLB (M4.4, [ADR-0019](docs/adr/0019-sostituzione-dei-segnaposto-con-modelli-glb.md)):
  - manifest dei modelli generato in build da `public/models/` (modulo virtuale `virtual:palazzolo/asset-manifest`, osservato anche in `npm run dev`), con l'impronta sha256 nell'URL;
  - il motore mostra il segnaposto, carica il GLB se esiste, li scambia e libera il segnaposto; se il modello fallisce resta il segnaposto (evento `model-failed`); la prontezza iniziale aspetta i modelli;
  - scena di prova con un monumento con modello (`test-pillar`) e uno senza (`test-chapel`), verificati da `tests/e2e/monuments.spec.ts`;
  - budget dei modelli in `budgets.json` (`models`): 3 MiB, 16 draw call, 60 000 triangoli, verificati da `check:budgets` su ogni GLB di `dist/models/`.
- `npm run assets:build` (M4.4.3): dagli export di Blender (`assets-src/exports/`) a `public/models/`:
  - validazione con glTF-Validator;
  - regole su texture e materiali;
  - gltfpack (unione, quantizzazione);
  - KTX2 (ETC1S per i colori, UASTC per i dati);
  - meshopt;
  - budget.
- Script Blender `blender/scripts/check_scene.py` ed `export_monument.py`, con le regole di modellazione in `monument_rules.py`, testate da pytest senza Blender.
- Dipendenze di sviluppo `gltfpack` 1.3.0 (MIT) e `gltf-validator` 2.0.0-dev.3.10 (Apache-2.0), senza dipendenze transitive.
- Punti di interesse e percorso di visita (M4.5, [ADR-0020](docs/adr/0020-punti-di-interesse-e-percorso-di-visita.md)):
  - marcatori dei POI nella scena (sprite di 28 px, sempre visibili), montati e smontati con la loro zona;
  - un clic o un tocco sul marcatore seleziona il POI (evento `poi:selected`); un trascinamento continua a muovere la camera;
  - sezione "Percorso di visita" sotto la scena: luoghi in ordine di visita, "Luogo precedente" e "Luogo successivo" ad anello, elenco dei POI del luogo corrente come pulsanti; scena ed elenco restano sincronizzati e ogni cambio è annunciato;
  - un luogo porta alla sua inquadratura d'arrivo, un POI lo inquadra da vicino con una distanza per tipo;
  - tasti `[` e `]` con la scena a fuoco; nuove voci nella finestra di aiuto;
  - nomi di luoghi e POI letti in build dai testi dei luoghi (`src/content/placeTexts.ts`).

### Modificato

- La pipeline (`build`) toglie dal layer degli edifici quelli che un monumento sostituisce (`monument.osm`); mondo rigenerato.
- Lo schema dei luoghi richiede che un campanile al centro sia più alto della facciata.
- L'encoder KTX2 del modello di prova è condiviso con `assets:build` (`scripts/lib/ktx.ts`); il modello resta identico byte per byte.
- La CI controlla con ruff e mypy anche gli script Blender.
- Le viste di riferimento del mondo mostrano i marcatori dei POI (baseline visive aggiornate); il conteggio delle draw call negli e2e li include.

## [0.4.0] - 2026-12-06

Milestone M3 — Edifici e strade da OSM: snapshot OpenStreetMap riproducibile, edifici LoD1 estrusi sul terreno e strade drappeggiate senza z-fighting, GLB quantizzati e compressi con meshopt, layer nel motore con l'attribuzione dei dati sempre visibile.

### Aggiunto

- Snapshot OpenStreetMap riproducibile (M3.1.1): `palazzolo-pipeline fetch` interroga Overpass con data fissa (`[osm]` in `config/palazzolo.toml`) per edifici e strade dell'area di interesse; la risposta, normalizzata (solo gli elementi, ordinati), è fissata con sha256 nel lock; nuovi tentativi con attese crescenti per gli errori passeggeri del servizio.
- GeoJSON derivati da OSM sotto ODbL (M3.1.2): `palazzolo-pipeline extract-osm` scrive in `pipeline/output/odbl/` edifici (poligoni e multipoligoni con cortili) e strade con `osm_id` e tag, coordinate al centimetro, una feature per riga, più l'avviso di licenza ODbL con l'attribuzione.
- Impronte e altezze degli edifici (M3.2, `buildings.py`): poligoni OSM riparati e semplificati in metri (`make_valid` di GEOS, tolleranza 10 cm, parti sotto i 2 m² scartate) e altezze da `height`, piani × 3,3 m o tipo di edificio, con la fonte registrata; il GeoJSON ODbL pubblica le impronte ripulite con `height_m` e `height_source`.
- Edifici estrusi sul terreno (M3.3, [ADR-0013](docs/adr/0013-estrusione-degli-edifici.md)):
  - solidi LoD1 chiusi dalle impronte del GeoJSON ODbL (`extrusion.py`), con base 1,5 m sotto il punto più basso del suolo e tetto almeno 2,5 m sopra il più alto;
  - `palazzolo-pipeline build` scrive per ogni zona `public/world/buildings/<zona>.glb` (`building_layer.py`): una mesh e un materiale per zona, con l'indice dell'edificio come attributo per vertice `_BUILDING_ID` e gli id OSM nelle `extras` (`buildingIds`);
  - layer `buildings` facoltativo nel manifest del mondo (Zod, JSON Schema esportato, pipeline); la scatola della zona contiene anche gli edifici; la fonte OSM (ODbL) tra le `sources`;
  - lo scrittore dei GLB accetta attributi per vertice dell'applicazione ed elenchi di stringhe nelle `extras`; i GLB del terreno restano identici byte per byte;
  - lo script dei budget somma tutti i layer di una zona.
- GLB degli edifici ottimizzati (M3.4, [ADR-0014](docs/adr/0014-compressione-dei-glb-del-mondo.md)):
  - lo scrittore GLB della pipeline quantizza su richiesta posizioni (uint16 al centimetro, scala sul nodo) e normali (int8), con `KHR_mesh_quantization`;
  - `palazzolo-pipeline build` comprime i GLB degli edifici con meshopt senza perdita, passandoli a `scripts/compress-glb.ts` (glTF Transform + encoder ufficiale di meshoptimizer, già in uso per il modello di prova): da 655 a 159 KiB; il terreno resta invariato;
  - budget per zona di draw call (≤ 10) e triangoli (≤ 30 000), contati sui GLB veri della build dallo script dei budget;
  - il job `pipeline` della CI installa Node e le dipendenze npm.
- Strade drappeggiate sul terreno (M3.5, [ADR-0015](docs/adr/0015-strade-drappeggiate.md)):
  - nastri per tipo di strada (carreggiata, pedonale, sentiero) con larghezze tipiche o il `width` OSM, uniti per genere e senza sovrapposizioni;
  - ritagliati sui triangoli della mesh del terreno e alzati di 0,2 m: strada e terreno non si incrociano mai, nemmeno sui crinali;
  - gallerie e ponti esclusi;
  - `palazzolo-pipeline build` scrive `public/world/roads/<zona>.glb`: una mesh con il colore per vertice (`COLOR_0`, una draw call per zona), quantizzata e compressa con meshopt;
  - layer `roads` facoltativo nel manifest del mondo;
  - lo scrittore GLB accetta i colori per vertice.
- Edifici e strade nella pagina Esplora (M3.6.1, [ADR-0016](docs/adr/0016-layer-delle-zone-nel-motore.md)):
  - il motore riceve per ogni zona un elenco di layer con il loro trattamento (`terrain`, `solid`, `draped`), li scarica in parallelo e mette in scena la zona intera;
  - i modelli quantizzati entrano in scena interi, con la scala del nodo;
  - le strade usano una copia del materiale con `polygonOffset`, posseduta e liberata dal layer: seconda difesa contro lo z-fighting;
  - E2E: ogni layer scaricato una volta e disegnato; budget di rendering alle inquadrature di riferimento (9 draw call e 14 086 triangoli alla vista d'insieme).
- Attribuzione dei dati sempre visibile nel viewer (M3.6.2): "© OpenStreetMap contributors" con il link a openstreetmap.org/copyright e il terreno TINITALY (INGV, CC BY 4.0) con il DOI, sopra la scena in alto a sinistra fin dal caricamento.
- Dipendenze della pipeline: `shapely` 2.2.0 (BSD-3-Clause, GEOS LGPL-2.1) e, per i tipi, `types-shapely` (Apache-2.0).

### Modificato

- Pagina Esplora: l'avviso di anteprima e la descrizione testuale della scena citano edifici e strade.

## [0.3.0] - 2026-12-06

Milestone M2 — Terreno: sistema di coordinate, pipeline del terreno da TINITALY a GLB deterministici con il manifest del mondo, terreno di Palazzolo nella pagina Esplora con quota del suolo e streaming delle zone.

### Aggiunto

- Sistema di coordinate (M2.1, ADR-0003): origine della scena in `content/world.json` (centro di Piazza del Popolo da OSM, UTM 33N arrotondato al metro, quota di riferimento 670 m); conversioni UTM ↔ scena e azimut → rotazione in TypeScript (`src/engine/geo/`) e in Python (`pipeline/palazzolo_pipeline/geo.py`, con WGS84 → UTM tramite pyproj), verificate con gli stessi vettori di test (`tests/fixtures/geo-vectors.json`) e con test di proprietà (hypothesis).
- Area di interesse e zone (M2.2.1) in `content/world.json`: Piazza del Popolo, Corso Vittorio Emanuele, Piazza San Paolo, rettangoli UTM ricavati dai riquadri OSM; primo schema Zod (`src/content/schema/world.ts`, da `astro/zod`), `npm run schema:export` verso `schemas/world.schema.json`, usato dalla pipeline con jsonschema; regole tra più campi nei due linguaggi con casi di test condivisi.
- Comando `palazzolo-pipeline fetch` (M2.2.2): scarica le fonti dichiarate in `pipeline/config/palazzolo.toml` (per ora il riquadro TINITALY 1.1 `w41010`, CC BY 4.0) con sha256 fissati in `pipeline/data/manifest.lock.json`; si ferma se una fonte cambia (`--update-lock` per accettarla), non lascia file parziali e verifica che le fonti coprano l'area di interesse.
- Comando `palazzolo-pipeline prepare` (M2.3.1): per ogni zona campiona il DEM su una griglia UTM 33N a passo 10 m, allineata in modo che zone adiacenti condividano i nodi del confine, con bilineare puntuale esatto; scrive GeoTIFF di lavoro deterministici.
- Mesh del terreno per zona (M2.3.2, ADR-0010): TIN adattiva con errore verticale massimo di 0,25 m rispetto al raster, tutti i nodi del bordo mantenuti (zone adiacenti senza fessure), normali dalla pendenza del raster, gonne di 2 m sul bordo; da 2 a 6 volte meno triangoli della griglia regolare.
- Comandi `palazzolo-pipeline build` e `validate` (M2.3.3, ADR-0011):
  - un GLB del terreno per zona in `public/world/terrain/`, scritto in proprio e deterministico (due esecuzioni, stessi byte);
  - il manifest del mondo `public/world/manifest.json`, con schema Zod `WorldManifestSchema` esportato in `schemas/world-manifest.schema.json` e regole condivise tra TypeScript e Python;
  - percorsi dei file solo relativi (niente URL esterni);
  - `validate` controlla impronte, origine e file orfani.
- Terreno di Palazzolo nella pagina Esplora (M2.4.1):
  - sottosistemi del motore `environment` (cielo e luci, prima nella scena di prova) e layer del terreno (un GLB per zona dall'`AssetManager`);
  - il viewer importa il manifest del mondo, convalidato in build dalla pagina, e carica i GLB con l'impronta come chiave di cache;
  - inquadrature "Vista d'insieme" dall'alto e "Verso il nord" su Piazza San Paolo;
  - la scena di prova resta con `?scene=test` per gli e2e del motore;
  - la camera resta almeno 2 m sopra il suolo (M2.4.2): quota del suolo nel motore (`GroundHeight`, griglia uniforme sui triangoli della superficie, alimentata dal layer del terreno);
  - testi della pagina e versione testuale descrivono il terreno.
- Streaming delle zone (M2.5, ADR-0012):
  - `ZoneStreamer` decide quali zone servono in base alla distanza della camera dalla loro scatola, con raggio di caricamento (1100 m) e di scaricamento (1300 m) e isteresi;
  - il sottosistema `zoneManager` carica e scarica le zone mentre la camera si muove e annulla all'arrivo i caricamenti non più necessari;
  - il layer del terreno diventa `placeTerrain`, sincrono;
  - la sonda dei test espone le zone in scena e un `goTo`;
  - e2e di streaming, annullamento e memoria (dieci andate e ritorno).
- Budget del mondo in `npm run check:budgets`: peso reale dei file di ogni zona (≤ 3 MiB) e totale (≤ 20 MiB), letti dal manifest in `dist/`.
- Dipendenze della pipeline: `scipy` 1.18.1 (BSD-3-Clause), `rasterio` 1.5.2 (BSD-3-Clause, con GDAL), `numpy` 2.5.5 (BSD-3-Clause), `pyproj` 3.8.0 (MIT), `jsonschema` 4.26.0 (MIT), `certifi` (MPL-2.0) e, per test e tipi, `hypothesis` 6.170.28 (MPL-2.0), `types-jsonschema` e `scipy-stubs` (BSD-3-Clause).

## [0.2.0] - 2026-12-05

Milestone M1 — Motore: motore 3D, pagina Esplora con scena di prova, navigazione da mouse, touch e tastiera, caricamento di modelli compressi, pannello di debug, caricamento accessibile e versione testuale.

### Aggiunto

- Nucleo del motore 3D (`src/engine/core/`): `Engine` con ciclo di vita ordinato dei sottosistemi (init in ordine, dispose in ordine inverso, pulizia su errore o chiusura durante il caricamento), `EventBus` tipizzato, `RenderLoop` con rendering on demand e pausa a pagina nascosta.
- Renderer e ridimensionamento (`src/engine/rendering/`, `src/engine/camera/`): `WebGLRenderer` creato in un solo punto con spazio colore sRGB e tone mapping Neutral, livelli di qualità con pixel ratio limitato (1 / 1,5 / 2), adattamento a ogni dimensione del canvas con `ResizeObserver`, camera prospettica con parametri motivati. L'`Engine` ora crea renderer, scena e camera a partire dal canvas.
- Pagina "Esplora in 3D" (`/it/esplora/`, `/en/explore/`) con scena di prova (piano, luci, solidi, indicatore del nord): il motore viene scaricato con un import dinamico solo lì e solo con WebGL2 (altrimenti un messaggio con link alla home); motore liberato quando si lascia la pagina. Link dalla home. Percorsi tradotti in un'unica tabella (`src/i18n/routes.ts`).
- Motore: sottosistemi aggiuntivi come factory con accesso a scena e camera, evento `rendered`, modalità deterministica (tempo congelato, DPR 1) per i test.
- Modalità test `?test` con sonda di sola lettura caricata solo in quel caso; e2e della pagina Esplora (avvio, ridimensionamento, pixel ratio, fallback senza WebGL2, bfcache) e primo test visivo della scena 3D.
- Script di budget: nessun Three.js nel JavaScript iniziale di alcuna pagina; resoconto del peso di ogni file JavaScript.
- Navigazione della camera in orbita (ADR-0007, `OrbitControls` di Three.js): mouse e touch, limiti di distanza, inclinazione e area, inerzia; transizioni animate tra inquadrature con taglio netto se `prefers-reduced-motion`; pulsanti "Vista d'insieme" e "Verso il nord" e istruzioni d'uso nella pagina Esplora; modalità `?test=live`; e2e dei gesti (anche touch a due dita) e test visivo del secondo bookmark.
- Scena utilizzabile da tastiera (frecce, Maiusc + frecce / W A S D, `+`/`−`) quando ha il focus, tramite azioni della camera normalizzate (`Engine.perform`); finestra di aiuto con i comandi (`<dialog>` modale nativo, `?` per aprirla); e2e di navigazione solo da tastiera, gestione del focus e axe a finestra aperta.
- Caricamento dei modelli GLB compressi (ADR-0008): `AssetManager` con cache e reference counting (un solo download per URL, risorse GPU liberate all'ultimo rilascio o alla chiusura, anche a caricamento in corso), `GLTFLoader` con meshopt e KTX2/Basis, decoder serviti dal nostro dominio con l'hash nel nome; il worker del decoder Basis è un file generato da Three.js con una CSP propria. Contatori del renderer (`Engine.renderStats`).
- Modello di prova `public/models/test-pillar.glb` (pilastro in conci di calcare, 13 KB) generato in modo deterministico da `scripts/build-test-model.ts` con KTX-Software in Docker (`tools/ktx/`) e glTF Transform; mostrato nella scena di prova.
- E2e del caricamento compresso e della CSP del decoder, test di memoria (10 cicli carica/scarica tornano ai contatori iniziali), progetto `e2e-webkit` in CI per il motore di Safari.
- Pannello di debug con `?debug` (ADR-0009): FPS, durata del frame, draw call, triangoli, geometrie e texture in memoria GPU, modelli in cache, inquadratura, opzione di rendering continuo; scritto senza dipendenze e senza HTML come stringa, scaricato solo con `?debug`. Lo script di budget verifica che il suo codice resti nel proprio chunk (regola `isolatedModules`).
- Schermata di caricamento accessibile nella pagina Esplora: barra di progresso nativa con i passi (download del motore, avvio della scena), annunciati con la scena pronta e gli errori da una regione `role="status"`.
- Versione testuale della pagina Esplora, raggiungibile in un clic da un link in cima e da ogni messaggio (senza WebGL2, senza JavaScript, dopo un errore); senza scena il riquadro si riduce al messaggio. E2e con caricamento trattenuto, WebGL2 assente e JavaScript disattivato; test visivi di caricamento e fallback.
- Dipendenze di sviluppo `@gltf-transform/core` e `@gltf-transform/extensions` 4.5.1, `meshoptimizer` 1.3.0 (MIT) per comporre i GLB.
- Dipendenza `three` 0.187.0 (MIT), con i tipi `@types/three` in sviluppo.

### Modificato

- CSP della pagina: `script-src 'self' 'wasm-unsafe-eval'` e `worker-src 'self'` (niente `blob:`, niente `'unsafe-eval'`); `'unsafe-eval'` confinato al worker del decoder Basis, senza accesso alla rete. Il server di test interpreta anche il distacco `! Header` di `_headers`.
- `SubsystemGroup`: un sottosistema il cui avvio fallisce dopo la chiusura del gruppo viene comunque distrutto; `Engine.init()` si conclude senza errore se il motore è stato chiuso durante l'avvio.
- Regressione visiva: tolleranza portata a **zero pixel diversi** (era lo 0,1% dei pixel, che lasciava passare modifiche reali); immagini di riferimento della home rigenerate in Docker.
- `localeHomePath` sostituita da `localePath(locale, 'home')` del nuovo modulo dei percorsi.

## [0.1.0] - 2026-12-04

Milestone M0 — Fondamenta: documentazione, progetto web e pipeline, qualità e CI. Tag apposto a posteriori (2026-12-05) sull'ultimo merge di M0. **Rimandato**: M0.5 (hosting e anteprime su Cloudflare), in attesa dell'account; entrerà in una versione successiva.

### Aggiunto

- Ricerca sulle best practice per web 3D, dati geografici, accessibilità PA, privacy, licenze e sicurezza (`docs/research/best-practices.md`).
- Documentazione iniziale: visione, architettura, roadmap, pipeline dati e asset, test, sicurezza, prestazioni, accessibilità, contributing, glossario 3D, devlog.
- ADR 0001–0006, accettati al checkpoint del 2026-12-04 (con nota sulle versioni effettive: Astro 7, TypeScript 6.0, Node 26.14 LTS).
- Licenza EUPL-1.2 per il codice; CC BY 4.0 per i contenuti originali; ODbL per i dati derivati da OSM.
- Sito statico Astro 7 con home provvisoria in italiano e inglese (`/it/`, `/en/`), layout accessibile (link "Salta al contenuto", landmark, selettore di lingua) e dizionari dell'interfaccia tipizzati.
- TypeScript strict ("strictest"), Node 26 LTS fissato in `.nvmrc`, npm con versioni esatte e senza script di installazione.
- ESLint con regole type-checked, accessibilità dei template Astro, confini tra moduli (`eslint/module-boundaries.js`) e divieto dei sink HTML (`eslint/safe-dom.js`), con test che ne verificano l'efficacia; Prettier.
- Vitest con soglie di copertura sui moduli di logica.
- Playwright: test end-to-end su desktop e mobile emulato, controlli axe (zero violazioni WCAG A/AA), regressione visiva in Docker.
- Script `npm run verify` che esegue in locale tutti i controlli.
- Progetto Python della pipeline dati (`pipeline/`, Python 3.14 con uv): configurazione TOML convalidata, comandi `fetch`, `build`, `validate` (ancora senza logica), ruff, mypy strict, pytest, pip-audit.
- Header HTTP di sicurezza (`public/_headers`: CSP restrittiva, HSTS, nosniff, Referrer-Policy, Permissions-Policy, COOP/CORP) e cache immutabile per i file con hash; server di test (`scripts/serve-dist.ts`) che li applica, con test e2e che ne verificano la presenza e l'efficacia.
- Script di budget (`npm run check:budgets`, soglie in `budgets.json`) e controllo dei link della documentazione (`npm run check:links`).
- CI su GitHub Actions (`.github/workflows/ci.yml`): job web, pipeline, e2e con regressione visiva nel container Playwright, Lighthouse CI, sicurezza (npm audit, pip-audit, zizmor); Actions fissate a SHA e permessi minimi.
- Dependabot per npm, uv e GitHub Actions con cooldown di 7 giorni (esclusi gli aggiornamenti major di TypeScript e `@types/node`, motivati in ADR-0001); `SECURITY.md`; template delle PR con la checklist di self-review; test di coerenza tra configurazioni (`tests/unit/ci-consistency.test.ts`).
- Impostazioni di sicurezza del repository GitHub: secret scanning con push protection, Dependabot alerts e security updates, segnalazione privata delle vulnerabilità, token dei workflow in sola lettura, pinning obbligatorio delle Actions, ruleset su `main` (PR e CI verde obbligatorie) versionato in `.github/rulesets/main.json`.
- `README.md`, `CLAUDE.md`, configurazione minima del repository (`.gitignore`, `.editorconfig`, `.gitattributes`).

[Unreleased]: https://github.com/SalvoLombardo/palazzolo3d/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/SalvoLombardo/palazzolo3d/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/SalvoLombardo/palazzolo3d/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/SalvoLombardo/palazzolo3d/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/SalvoLombardo/palazzolo3d/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/SalvoLombardo/palazzolo3d/releases/tag/v0.1.0
