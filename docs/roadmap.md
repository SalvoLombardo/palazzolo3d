# Roadmap

> Struttura: **milestone → tappe → sottotappe**.
> - **Milestone** (M0…M8): un incremento visibile, chiuso da un tag semver, una voce nel [devlog](devlog/README.md) con screenshot e l'aggiornamento del [CHANGELOG](../CHANGELOG.md).
> - **Tappa** (es. M1.4): un branch e una pull request verso `main`.
> - **Sottotappa** (es. M1.4.2): uno o pochi commit, con un criterio di completamento verificabile e i test previsti.
>
> Le milestone M0–M8 sono il **perimetro del prototipo**. Le fasi P1–P9 in fondo sono il **prodotto completo**, pianificate solo a grandi linee: verranno dettagliate se il progetto viene approvato.
>
> La roadmap è un documento vivo: se in corso d'opera una tappa va divisa o riordinata, la modifica si fa qui nella stessa PR, con una riga nel devlog.

Legenda: 🔴 richiede una tua decisione/azione · ✅ completata · ⏳ in corso

## Sintesi

| Milestone | Obiettivo | Tag | Risultato visibile |
|---|---|---|---|
| M0 | Fondamenta | v0.1.0 | Repository, documentazione, tooling, CI verde, pagina "hello" in anteprima |
| M1 | Motore di base | v0.2.0 | Scena di prova navigabile da desktop e touch, pannello debug, caricamento |
| M2 | Terreno | v0.3.0 | Il terreno reale di Palazzolo in scena, nel sistema di coordinate corretto |
| M3 | Edifici e strade da OSM | v0.4.0 | Il centro storico in volumi bianchi sul terreno, con le strade |
| M4 | Luoghi e POI | v0.5.0 | Le tre aree con segnaposto dei monumenti e POI selezionabili |
| M5 | Atmosfera | v0.6.0 | Stile low-poly curato: luce, pietra, coppi, arredi, vegetazione |
| M6 | Contenuti | v0.7.0 | Schede IT/EN, pagine alternative non-3D, crediti |
| M7 | Mobile, prestazioni, accessibilità | v0.8.0 | Budget rispettati su dispositivi reali, audit di accessibilità |
| M8 | Demo pubblica | v0.9.0 | Demo online, privacy, accessibilità, materiale di presentazione |

---

## M0 — Fondamenta · `v0.1.0`

### M0.1 Ricerca e documentazione iniziale ✅

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M0.1.1 ✅ | Ricerca best practice | `docs/research/best-practices.md` con fonti | Revisione |
| M0.1.2 ✅ | Documentazione iniziale, ADR 0001–0006, roadmap | Tutti i file di §3.2 della richiesta presenti | Revisione; link verificati in M0.4.3 |
| M0.1.3 ✅ | `git init`, struttura minima, primo commit | `git log` mostra il commit `docs: …` su `main` | — |
| M0.1.4 ✅ | **Checkpoint di revisione** (approvato il 2026-12-04: tutti gli ADR, licenza EUPL-1.2, repository pubblico) | ADR 0001–0006 approvati (stato → `Accettato`) o modificati; domande aperte risolte | — |

### M0.2 Progetto web ✅

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M0.2.1 ✅ | Astro + TypeScript strict; versione Node fissata (`.nvmrc`, `engines`); `.npmrc` (`save-exact`, `engine-strict`, `ignore-scripts`) | `npm run dev` mostra una pagina segnaposto IT; `npm run build` produce `dist/` | Build eseguita in CI |
| M0.2.2 ✅ | ESLint (type-checked) + Prettier + regole di confine tra moduli | `npm run lint` passa; un import vietato da `engine/` verso `app/` fallisce | Test del lint: file fixture con import vietato deve produrre errore |
| M0.2.3 ✅ | Struttura cartelle (§3 di architecture.md) con un `README.md` per modulo; import relativi, niente alias (motivazione in `src/README.md`) | Albero conforme | Typecheck, lint dei confini |
| M0.2.4 ✅ | Vitest + coverage | `npm test` esegue un primo test reale (es. funzione di utilità) | Il test stesso; soglia di coverage configurata |
| M0.2.5 ✅ | Playwright: smoke test e2e, axe, script Docker per test visivi | `npm run test:e2e` verde in locale; `npm run test:visual` gira in Docker | Home risponde 200, `<html lang="it">`, zero violazioni axe |

### M0.3 Progetto Python della pipeline ✅

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M0.3.1 ✅ | Progetto `pipeline/` con uv, Python 3.14, ruff, mypy strict, pytest | `uv run palazzolo-pipeline --help` funziona | `uv run pytest` verde; `ruff check`, `mypy` puliti |
| M0.3.2 ✅ | Struttura comandi (`fetch`, `build`, `validate`) e configurazione da file | Comandi presenti, senza logica | Test della CLI (parsing argomenti) |

### M0.4 CI e sicurezza della supply chain ✅

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M0.4.1 ✅ | Workflow CI: lint, typecheck, unit TS e Python, build; Actions fissate a SHA; `permissions: contents: read` | CI verde su una PR | La CI stessa |
| M0.4.2 ✅ | Job e2e nel container Playwright | Report Playwright come artefatto | — |
| M0.4.3 ✅ | Dependabot (npm, uv/pip, github-actions), `npm audit`, `pip-audit`, zizmor, controllo link Markdown | Job "security" verde | Una dipendenza vulnerabile di prova fa fallire il job (verificato una volta, documentato) |
| M0.4.4 ✅ | Script di budget (peso bundle e asset) + Lighthouse CI sulle pagine statiche | Report nel log CI; soglie in `budgets.json` | Il superamento di una soglia fa fallire la CI (test dello script) |
| M0.4.5 ✅ | File `_headers` con CSP e header di sicurezza; CSP compatibile con Astro (nessuno script inline) | `dist/_headers` presente e valido | Test e2e: nessuna violazione CSP in console (server locale che applica gli header) |
| M0.4.6 ✅ | Protezione di `main`, secret scanning e push protection | Impostazioni attive su GitHub, applicate con `gh api` ([security.md](security.md#impostazioni-del-repository)) | Test: i controlli richiesti dal ruleset coincidono con i job della CI |

### M0.5 Hosting e anteprime (ADR-0005 approvato; 🔴 serve la creazione dell’account Cloudflare)

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M0.5.1 | Progetto Cloudflare, token a privilegi minimi in GitHub Secrets, deploy da Actions | URL di anteprima commentato su ogni PR | — |
| M0.5.2 | Verifica header sull'anteprima | Test che legge gli header della URL di anteprima | Test e2e `security-headers.spec.ts` |

**Chiusura M0**: tag `v0.1.0`, CHANGELOG, devlog `M0` con screenshot della CI e della pagina segnaposto. ✅ Tag apposto il 2026-12-05 sull'ultimo merge di M0, con M0.5 rimandato (in attesa dell'account Cloudflare).

---

## M1 — Motore di base · `v0.2.0`

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| **M1.1** ✅ | **Nucleo del motore** | | |
| M1.1.1 ✅ | Interfaccia `Subsystem`, `Engine` con `init`/`dispose` ordinati | `Engine` crea e distrugge sottosistemi fittizi nell'ordine giusto | Unit: ordine di init/dispose, idempotenza di `dispose` |
| M1.1.2 ✅ | `EventBus` tipizzato | Eventi con payload tipizzati; listener rimossi al dispose | Unit: emissione, rimozione, nessun leak |
| M1.1.3 ✅ | `RenderLoop` con `dt`, pausa quando la scheda è nascosta, rendering on demand | Il loop non renderizza se nulla cambia | Unit con `requestAnimationFrame` finto |
| **M1.2** ✅ | **Renderer e resize** | | |
| M1.2.1 ✅ | `createRenderer` (color management, tone mapping, pixel ratio limitato) | Unico punto di creazione del renderer | Unit: calcolo pixel ratio per tier |
| M1.2.2 ✅ | Resize con `ResizeObserver`, aggiornamento camera | Canvas nitido a ogni dimensione | Unit: viewport, renderer e camera aggiornati (con `ResizeObserver` finto). E2E nel browser con la prima pagina che usa il motore (M1.3.1) |
| **M1.3** ✅ | **Scena di prova e pagina "Esplora"** | | |
| M1.3.1 ✅ | Pagine `/it/esplora/` e `/en/explore/`, import dinamico del viewer | Il JS 3D viene scaricato solo in quella pagina | Test di budget: home senza `three` nel bundle; E2E: cambio viewport → dimensioni del canvas e aspetto corretti (da M1.2.2) |
| M1.3.2 ✅ | Scena di prova: piano, luci, alcuni solidi | Scena visibile | **Primo test visivo** (inquadratura fissa) |
| M1.3.3 ✅ | Modalità test deterministica (`?test`: tempo congelato, DPR 1, `data-ready`) | Screenshot identici in esecuzioni ripetute | Test visivo ripetuto 3 volte senza differenze |
| **M1.4** ✅ | **Camera e controlli** | | |
| M1.4.1 ✅ | ADR-0007: libreria dei controlli (OrbitControls/MapControls vs camera-controls) | ADR accettato ([ADR-0007](adr/0007-controlli-della-camera.md)) | — |
| M1.4.2 ✅ | Controlli orbita desktop e touch con vincoli (distanza, angolo, niente sotto il suolo) | Navigazione fluida su desktop e su telefono (emulato ✅; reale ✅ 2026-12-07, verifica manuale del proprietario) | E2E con emulazione mobile: gesti → camera cambia entro i vincoli |
| M1.4.3 ✅ | Bookmark della camera e transizioni; `prefers-reduced-motion` → taglio netto | Salto animato tra due bookmark | Unit: interpolazione; E2E: con reduced motion niente animazione |
| **M1.5** ✅ | **Input e tastiera** | | |
| M1.5.1 ✅ | Normalizzazione input in azioni; scorciatoie da tastiera | Scena utilizzabile solo da tastiera | E2E: frecce/`+`/`-` muovono la camera |
| M1.5.2 ✅ | Finestra di aiuto accessibile con le scorciatoie | Dialog con focus intrappolato e `Esc` | E2E + axe |
| **M1.6** ✅ | **AssetManager** | | |
| M1.6.1 ✅ | Loader GLB con meshopt e KTX2 (decoder auto-ospitati: in `/_astro/` con l'hash nel nome invece che in `public/`, ADR-0008) | Carica un GLB di prova compresso | E2E: GLB caricato; nessuna violazione CSP (`wasm-unsafe-eval`, `worker-src 'self'` senza `blob:`: worker del decoder come file con CSP propria, ADR-0008) |
| M1.6.2 ✅ | Cache e reference counting, `release` → `dispose` | Due richieste dello stesso URL = un download | Unit con loader finto: conteggi e dispose |
| M1.6.3 ✅ | Test di memoria | Carica/scarica 10 volte → `renderer.info.memory` torna al valore iniziale | E2E `memory.spec.ts` |
| **M1.7** ✅ | **Debug** | | |
| M1.7.1 ✅ | Pannello di debug + statistiche (FPS, draw call, triangoli, memoria GPU) con `?debug` (pannello proprio invece di lil-gui, ADR-0009) | Pannello visibile solo con `?debug` | Test di budget: il pannello è assente dal bundle principale |
| **M1.8** ✅ | **Caricamento e fallback** | | |
| M1.8.1 ✅ | Schermata di caricamento accessibile (progresso annunciato) | Progresso visibile e annunciato | E2E + axe |
| M1.8.2 ✅ | Fallback senza WebGL2 → elenco luoghi e pagine testuali (per ora versione testuale della scena e link alla home: l'elenco dei luoghi si aggiunge con M4.2 e M6.3, quando esistono dati e pagine) | Nessun vicolo cieco | E2E con WebGL disabilitato |

**Chiusura M1**: tag `v0.2.0`, devlog con screenshot/video della scena di prova su desktop e telefono. ✅ 2026-12-05.

---

## M2 — Terreno · `v0.3.0`

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| **M2.1** ✅ | **Sistema di coordinate** | | |
| M2.1.1 ✅ | Origine della scena fissata (centro Piazza del Popolo, da OSM) in `content/world.json`; ADR-0003 → Accettato | Valori documentati | — |
| M2.1.2 ✅ | `geo` in Python e TypeScript con vettori di test condivisi | Stessi risultati nei due linguaggi | pytest + Vitest su `tests/fixtures/geo-vectors.json`; proprietà andata/ritorno (hypothesis) |
| **M2.2** | **Acquisizione DEM** | | |
| M2.2.1 ✅ | Area di interesse (AOI) e zone iniziali definite | Poligoni in `content/world.json` | Validazione schema |
| M2.2.2 ✅ | Download TINITALY 1.1 con checksum; registro attribuzioni | `pipeline/data/manifest.lock.json` con sha256 | pytest: verifica checksum (con file finto) |
| M2.2.3 ⏸️ | Verifica licenza DTM SITR 2 m; se CC BY 4.0, download via WCS (licenza non confermata: **rimandato** per decisione del proprietario del 2026-12-05, il prototipo usa solo TINITALY) | Licenza documentata con fonte; se dubbia → richiesta scritta al SITR | — |
| **M2.3** | **Elaborazione terreno** | | |
| M2.3.1 ✅ | Riproiezione EPSG:32633, ritaglio, ricampionamento | Raster di lavoro per zona | pytest con DEM sintetico (piano inclinato noto) |
| M2.3.2 ✅ | Mesh TIN adattiva per zona con "gonne" sui bordi | Errore verticale max ≤ soglia (es. 0,5 m in centro) | pytest: errore massimo rispetto al raster; nessuna fessura tra zone adiacenti |
| M2.3.3 ✅ | Export GLB + manifest del mondo; esecuzione deterministica | Due esecuzioni → stesso hash | pytest: determinismo; validazione manifest con JSON Schema |
| **M2.4** ✅ | **Terreno nel motore** | | |
| M2.4.1 ✅ | Layer `terrain` caricato dal manifest; normali e materiale semplice | Il terreno di Palazzolo è visibile e orientato correttamente (Nord = −Z) | Test visivo: vista dall'alto confrontata con riferimento; unit: Nord → z < 0 |
| M2.4.2 ✅ | Campionamento quota per vincolare la camera | La camera non entra nel terreno | Unit su campionatore; E2E: zoom estremo |
| **M2.5** ✅ | **Streaming delle zone** | | |
| M2.5.1 ✅ | `ZoneManager` con raggi e isteresi | Zone caricate/scaricate al muoversi della camera | Unit: percorso simulato della camera → sequenza attesa di eventi |
| M2.5.2 ✅ | Annullamento caricamenti e dispose | Nessun leak muovendosi avanti e indietro | E2E memoria |

**Chiusura M2**: tag `v0.3.0`, devlog con confronto tra rilievo reale (foto/ortofoto) e scena. ✅ 2026-12-06 ([devlog](devlog/m2-terreno.md)): orientamento, quote e fedeltà al DEM verificati; il confronto visivo con foto o ortofoto attende un'immagine con licenza compatibile (vedi devlog).

---

## M3 — Edifici e strade da OSM · `v0.4.0`

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| **M3.1** ✅ | **Dati OSM** | | |
| M3.1.1 ✅ | Query Overpass con data fissa; snapshot grezzo con checksum | Dati riproducibili | pytest: parsing di una fixture OSM |
| M3.1.2 ✅ | Export GeoJSON derivati sotto ODbL in `pipeline/output/odbl/` | File presenti con licenza e attribuzione | Test: ogni feature ha `osm_id` |
| **M3.2** ✅ | **Pulizia e altezze** | | |
| M3.2.1 ✅ | Validità poligoni, multipoligoni con cortili, semplificazione | Nessuna geometria invalida | pytest: fixture con buchi, auto-intersezioni, nodi duplicati |
| M3.2.2 ✅ | Altezze: `height` → `building:levels` × 3,3 m → default per tipo; fonte registrata | Ogni edificio ha altezza e fonte | pytest: tabella di casi |
| **M3.3** ✅ | **Estrusione** | | |
| M3.3.1 ✅ | Estrusione LoD1 (tetto piano), base = min DEM sotto l'impronta, fondazione interrata | Nessun edificio sospeso | pytest: base ≤ quota terreno in ogni vertice; mesh chiusa |
| M3.3.2 ✅ | Id dell'edificio come attributo dei vertici (per selezione futura) | Id leggibile in scena | pytest + unit TS |
| **M3.4** ✅ | **Ottimizzazione** | | |
| M3.4.1 ✅ | Merge per zona e materiale; export GLB meshopt | ≤ budget draw call e triangoli per zona | Script di budget in CI |
| **M3.5** ✅ | **Strade** | | |
| M3.5.1 ✅ | Nastri per tipo di strada drappeggiati sul terreno, senza z-fighting | Strade visibili e pulite | pytest geometrico; test visivo (con il layer nel motore, fatto in M3.6) |
| **M3.6** ✅ | **Nel motore** | | |
| M3.6.1 ✅ | Layer `buildings` e `roads` | Centro storico riconoscibile | Test visivi alle inquadrature di riferimento; E2E: `renderer.info.render.calls` ≤ budget |
| M3.6.2 ✅ | Attribuzione "© OpenStreetMap contributors" sempre visibile nel viewer | Visibile senza interazione | E2E: testo presente e link a `openstreetmap.org/copyright` |

**Chiusura M3**: tag `v0.4.0`, devlog con vista dall'alto e a livello strada. ✅ 2026-12-06 ([devlog](devlog/m3-edifici-strade.md)): vista d'insieme, vista verso nord e tre viste a livello strada; limiti noti (altezze stimate, piazze, ponti) elencati nel devlog.

---

## M4 — Luoghi e punti di interesse · `v0.5.0`

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| **M4.1** ✅ | **Schemi dei contenuti** | | |
| M4.1.1 ✅ | Schemi Zod: `World`, `Place`, `Poi`, `CameraBookmark`, `MonumentRef`, `PlaceholderSpec` | Tipi dedotti usati dal codice | Unit: fixture valide/non valide |
| M4.1.2 ✅ | `schema:export` → JSON Schema; controllo di allineamento in CI | Schemi committati e aggiornati | CI fallisce se gli schemi non sono rigenerati |
| M4.1.3 ✅ | `content:check`: riferimenti, traduzioni, alt delle immagini, niente HTML grezzo | Errori leggibili con file e riga | Unit su fixture con ogni tipo di errore |
| **M4.2** ✅ | **Dati dei tre luoghi** | | |
| M4.2.1 ✅ | `place.json` di San Sebastiano, San Paolo, Corso (posizioni da OSM, bookmark) | Validazione verde | `content:check` |
| **M4.3** ✅ | **Segnaposto procedurali** ([ADR-0018](adr/0018-segnaposto-procedurali-dei-monumenti.md)) | | |
| M4.3.1 ✅ | Generatore `church-baroque` (facciata a ordini, timpano, campanile opzionale; anche cupola e torre centrale) | Segnaposto riconoscibile e proporzionato | Unit: bounding box = parametri; test visivo |
| M4.3.2 ✅ | Ancoraggio e azimut dai contenuti (con fondazione sul terreno; la pipeline toglie l'edificio OSM che il monumento sostituisce) | Facciata orientata verso la piazza | Unit: azimut → rotazione; test visivo |
| **M4.4** ✅ | **Sostituzione con GLB** ([ADR-0019](adr/0019-sostituzione-dei-segnaposto-con-modelli-glb.md)) | | |
| M4.4.1 ✅ | `asset-manifest.json` generato in build | Elenco modelli con hash, peso, triangoli | Unit dello script |
| M4.4.2 ✅ | Motore: GLB se presente, altrimenti segnaposto; swap con dispose | Mettendo un GLB nella cartella, appare senza modifiche al codice | E2E con GLB fixture presente/assente |
| M4.4.3 ✅ | `assets:build` (glTF Transform: meshopt, KTX2, validazione, budget) + script Blender di export | GLB ottimizzati e validati | Test: GLB fuori budget → errore; glTF-Validator senza errori |
| **M4.5** ✅ | **POI e selezione** ([ADR-0020](adr/0020-punti-di-interesse-e-percorso-di-visita.md)) | | |
| M4.5.1 ✅ | Picking con raycasting; evento `poi:selected` | Clic/tap su POI lo seleziona | E2E clic su coordinate note |
| M4.5.2 ✅ | DOM parallelo: elenco POI come pulsanti; sincronizzazione con la scena | Tab tra i POI, Invio sposta la camera | E2E tastiera + axe |
| M4.5.3 ✅ | Navigazione tra luoghi lungo il Corso (precedente/successivo, elenco) | Percorso completo da tastiera e touch | E2E |

**Chiusura M4**: tag `v0.5.0`, devlog con i tre luoghi e i segnaposto. ✅ 2026-12-07 ([devlog](devlog/m4-luoghi-poi.md)): vista d'insieme, inquadrature d'arrivo dei tre luoghi, POI selezionati, elenco del percorso, scena di prova con modello e segnaposto; limiti noti (misure stimate, nessun modello vero, marcatori sovrapposti, scheda del POI in M6) elencati nel devlog.

---

## M5 — Atmosfera · `v0.6.0`

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M5.1 ⏳ | Guida di stile visiva (palette, materiali condivisi, riferimenti fotografici) in [`docs/art-direction.md`](art-direction.md) | Documento approvato (🔴 bozza in attesa di approvazione; riferimenti fotografici da raccogliere) | Revisione |
| M5.2 ✅ | Illuminazione: luce emisferica + sole direzionale, nebbia/cielo a gradiente, tone mapping ([ADR-0021](adr/0021-luce-cielo-e-nebbia.md)) | Luce mediterranea coerente (sole del mattino d'estate, scelto dal proprietario) | Test visivi aggiornati con revisione esplicita (prima/dopo nella PR) |
| M5.3 | Ombre per tier di qualità (shadow map limitata o ombre precalcolate) | Ombre leggibili, FPS nel budget | Test visivo; misura su dispositivo (protocollo M7) |
| M5.4 | Materiali degli edifici (variazioni di pietra via colore per vertice), tetti a falde in coppi per edifici semplici | Centro storico "caldo" e coerente | pytest (tetti); test visivi |
| M5.5 | Arredi urbani con `InstancedMesh` (lampioni, panchine) da OSM e contenuti | Una draw call per tipo | E2E: draw call ≤ budget |
| M5.6 | Vegetazione low-poly instanziata | Alberi nelle piazze e nei giardini | Test visivo; budget triangoli |

**Chiusura M5**: tag `v0.6.0`, devlog "prima/dopo".

---

## M6 — Contenuti · `v0.7.0`

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M6.1 | Infrastruttura i18n: rotte, dizionari UI tipizzati, selettore lingua, `hreflang` | Ogni pagina esiste in IT e EN | Typecheck (chiavi mancanti); E2E: cambio lingua mantiene la pagina |
| M6.2 | Schede POI nell'overlay con rendering sicuro | Schede leggibili e accessibili | Unit/E2E: stringa con `<script>` mostrata come testo; axe |
| M6.3 | Pagine non-3D dei luoghi: testo, immagini con alt, POI, pianta statica; elenco dei luoghi nella versione testuale di Esplora (M1.8.2) | Contenuto equivalente al 3D | E2E navigazione; axe; Lighthouse a11y = 100 |
| M6.4 🔴 | Testi IT/EN dei tre luoghi con fonti (bozze marcate "da revisionare") | Testi approvati da te/lo studio | `content:check` |
| M6.5 | Pagina crediti generata dal registro attribuzioni e dal manifest | Ogni fonte usata è citata | Test: ogni sorgente nel manifest compare nei crediti |

**Chiusura M6**: tag `v0.7.0`, devlog con schede e pagine alternative.

---

## M7 — Mobile, prestazioni, accessibilità · `v0.8.0`

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M7.1 | Protocollo di misura su dispositivi di riferimento; prima campagna di misure | Report in `docs/performance.md` | Manuale, documentato |
| M7.2 | Tier di qualità adattivi tarati sulle misure | ≥ 30 FPS stabili sul dispositivo di riferimento | Misura su dispositivo |
| M7.3 | Ottimizzazione caricamento (priorità, preload, cache immutabile per asset con hash) | Budget di caricamento rispettati | Lighthouse CI + script di budget |
| M7.4 | Rivalutazione WebGPU (ADR-0002) | Nuovo ADR o conferma motivata | Misure comparative |
| M7.5 | Audit WCAG 2.1 AA manuale (+ criteri 2.2), test con NVDA e VoiceOver | Report con problemi e correzioni | Checklist in `docs/accessibility.md` |
| M7.6 | Correzioni: zoom 200%/400%, contrasti, focus, reduced motion | Nessun problema bloccante aperto | axe + verifica manuale |

**Chiusura M7**: tag `v0.8.0`, devlog con le misure.

---

## M8 — Demo pubblica · `v0.9.0`

| # | Sottotappa | Completamento verificabile | Test |
|---|---|---|---|
| M8.1 🔴 | Deploy di produzione (dominio da decidere), HSTS attivo | Demo online | Test header sulla produzione; Lighthouse |
| M8.2 | Informativa privacy essenziale, dichiarazione di accessibilità (bozza su modello AgID), crediti | Pagine pubblicate IT/EN | E2E + axe |
| M8.3 | Materiale di presentazione: video della demo, slide, scheda tecnica di una pagina | Materiale in `docs/presentation/` | Revisione |
| M8.4 | Revisione finale (checklist sicurezza e accessibilità), tag | `v0.9.0` = prototipo consegnato | Tutta la CI |

---

## Prodotto completo (fasi successive, se approvato)

| Fase | Contenuto | Note |
|---|---|---|
| P1 | Teatro Greco e area archeologica di Akrai | Autorizzazioni del Parco Archeologico; possibile rilievo fotogrammetrico |
| P2 | Altri luoghi del centro storico | Solo dati e asset (architettura §13) |
| P3 | CMS headless per i redattori | Git-based o headless; stessi schemi |
| P4 | Tour guidati e audioguide | Nuovi tipi di contenuto; trascrizioni obbligatorie |
| P5 | Passeggiata a livello strada | Camera in prima persona, collisioni |
| P6 | Migrazione AWS e dominio istituzionale | IaC, regione UE |
| P7 | Analytics cookieless (se richiesto) | Valutazione privacy con il Comune |
| P8 | Altre lingue | Configurazione + contenuti |
| P9 | `v1.0.0` | Dichiarazione di accessibilità definitiva, collaudo |
