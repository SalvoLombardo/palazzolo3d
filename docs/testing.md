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
- validazione dei contenuti (schemi Zod con fixture valide e non valide);
- `EventBus`, `RenderLoop` (con `requestAnimationFrame` finto), ordine di `init`/`dispose`;
- `AssetManager` con loader finti (cache, reference counting, chiamate a `dispose`);
- generatori procedurali dei segnaposto (dimensioni della bounding box, numero di vertici, determinismo);
- `ZoneManager` (percorso simulato della camera → sequenza di eventi attesa);
- script Node (budget, manifest degli asset, export degli schemi).

**Come**: file `*.test.ts` accanto al codice o in `tests/unit/`. Le dipendenze dal browser (`requestAnimationFrame`, visibilità della pagina) sono iniettate come interfacce: i test usano versioni finte in file `*.fixture.ts` (es. `src/engine/core/frameFakes.fixture.ts`), esclusi dalla copertura e mai importati dal codice di produzione. Gli oggetti Three.js "matematici" (`Vector3`, `Matrix4`, `BufferGeometry`) funzionano in Node senza GPU e si testano normalmente.

**Soglie**: coverage minima 80% su `src/engine/core`, `src/engine/geo`, `src/content/schema`, `src/engine/assets`, `src/engine/world`; nessuna soglia sul codice di sola presentazione.

## 2. End-to-end (Playwright)

**Flussi principali** (crescono con le milestone):

- la home risponde, ha `lang` corretto, il selettore lingua funziona;
- la pagina Esplora carica la scena ed emette `data-ready`;
- navigazione tra luoghi da mouse, touch (emulazione mobile) e tastiera;
- selezione di un POI → scheda aperta → link alla pagina non-3D;
- fallback senza WebGL2 → contenuti alternativi;
- nessun errore in console e **nessuna violazione CSP** (server locale che applica gli stessi header della produzione);
- test di **memoria**: carica/scarica zone ripetutamente → `renderer.info.memory` torna ai valori iniziali;
- **draw call**: alle inquadrature di riferimento `renderer.info.render.calls` ≤ budget.

**Accessibilità automatica**: `@axe-core/playwright` su ogni pagina, **zero violazioni** dei criteri WCAG 2.0/2.1/2.2 A e AA rilevabili automaticamente (`tests/e2e/accessibility.spec.ts`). axe copre solo una parte dei criteri WCAG: il resto è nella checklist manuale di [accessibility.md](accessibility.md).

**Server di test con gli header di produzione**: Playwright non usa `astro preview` ma `scripts/serve-dist.ts`, un piccolo server Node senza dipendenze che serve `dist/` sulla porta **4329** applicando le regole di `public/_headers` (interpretate da `scripts/lib/headers-file.ts`, lo stesso formato che legge Cloudflare). Così CSP e header di sicurezza si verificano in locale e in CI esattamente come in produzione (`tests/e2e/security-headers.spec.ts`, incluso uno script inline iniettato che la CSP deve bloccare). `reuseExistingServer: false`: un server dimenticato acceso su quella porta non può falsare i test.

**Hook di test**: in modalità test (`?test`) il viewer espone un oggetto di sola lettura `window.__palazzolo3dTest` con stato e statistiche (inquadratura corrente, `renderer.info`). Non è incluso nella build di produzione (verificato da un test sul bundle).

## 3. Regressione visiva

Obiettivo: accorgersi automaticamente se una modifica cambia l'aspetto della scena.

- **Ambiente**: immagine Docker ufficiale di Playwright (versione fissata), Chromium con rasterizzatore software **SwiftShader** (WebGL senza GPU). Le immagini di riferimento si generano **solo** lì (`npm run test:visual:update`), mai direttamente sul Mac: GPU e driver diversi producono pixel diversi.
- **Determinismo** (modalità `?test`): tempo congelato, nessuna animazione, `devicePixelRatio = 1`, viewport fissa (es. 1280×720 e 390×844), seed fisso per il procedurale, transizioni di camera istantanee; lo scatto avviene solo dopo l'attributo `data-ready` sul canvas.
- **Inquadrature**: definite nei contenuti come bookmark marcati `"visualTest": true` (2–3 per luogo + una vista d'insieme). Così, aggiungendo un luogo, si aggiungono anche le sue inquadrature di test.
- **Tolleranza**: `maxDiffPixelRatio` molto bassa (es. 0,1%) e `threshold` per l'antialiasing; da tarare in M1.3.3.
- **Aggiornamento dei riferimenti**: solo quando il cambiamento è voluto, in un commit separato (`test: update visual baselines for …`) con le immagini prima/dopo citate nella PR. Il report HTML di Playwright mostra le differenze.
- Le immagini di riferimento delle milestone vengono copiate anche in `docs/devlog/` come documentazione visiva.

## 4. Budget e qualità della pagina

- **Script di budget** (`scripts/check-budgets.ts`, logica in `scripts/lib/budgets.ts`): peso gzip di JS e CSS caricati da ogni pagina HTML, peso dei chunk caricati a richiesta, peso totale di `dist/`, divieto di script e stili inline (romperebbero la CSP). Soglie in `budgets.json`, derivate da [performance.md](performance.md). Fallisce la CI se superate. Da M2/M3 si aggiungono peso degli asset per zona, triangoli e texture dei GLB.
- **Lighthouse CI** (`lighthouserc.json`) sulla build statica: accessibilità = 1,0 sulle pagine non-3D, best practices ≥ 0,95, prestazioni ≥ 0,9 (bloccanti); SEO solo come avviso finché il sito non ha un dominio definitivo (gli `hreflang` richiedono URL assoluti). Sulla pagina Esplora si verificheranno peso e tempi del guscio (FCP/LCP), non gli FPS. I report restano artefatti della CI: nessun caricamento su server pubblici di terzi. Ogni pagina viene misurata **3 volte** e per le soglie conta il risultato migliore (comportamento predefinito di LHCI): con una sola misura il rumore dei runner condivisi faceva oscillare il punteggio prestazioni di una pagina senza JavaScript tra 0,86 e 1 (PR #5).
- **Link della documentazione** (`scripts/check-links.ts`): ogni link relativo nei file Markdown versionati deve puntare a un file e a un'ancora esistenti.
- **Coerenza della configurazione** (`tests/unit/ci-consistency.test.ts`): versione dell'immagine Playwright della CI = versione di `@playwright/test`; tutte le Actions fissate a SHA; `.nvmrc` dentro il range `engines`; template della PR identico alla checklist di [contributing.md](contributing.md#checklist-di-self-review).

<a id="ci"></a>

## Integrazione continua (GitHub Actions)

`.github/workflows/ci.yml` gira su ogni pull request e su ogni push su `main`. I job sono indipendenti e paralleli:

| Job | Runner | Cosa verifica |
|---|---|---|
| `web` | ubuntu-24.04 | Prettier, ESLint, typecheck, Vitest con copertura, build, budget, link |
| `pipeline` | ubuntu-24.04 | ruff (lint e formattazione), mypy strict, pytest |
| `e2e` | **ubuntu-24.04-arm**, container Playwright fissato per digest | e2e desktop e mobile, axe, header, **regressione visiva** |
| `lighthouse` | ubuntu-24.04 | Lighthouse CI sulle pagine statiche |
| `security` | ubuntu-24.04 | `npm audit --audit-level=high`, `pip-audit`, zizmor sui workflow |

Perché il job `e2e` gira su arm64: le immagini di riferimento visive sono generate in Docker su un Mac Apple Silicon, quindi in Linux arm64. La stessa immagine Docker su un'architettura diversa può produrre differenze di pochi pixel nel rendering dei font; usando la stessa architettura i confronti sono esatti. Se in futuro le immagini di riferimento si rigenereranno in CI, si potrà tornare a x86.

Verifica una tantum del job `security` (M0.4.3, 2026-12-04): in un progetto di prova con `lodash@4.17.20` (vulnerabilità nota di gravità alta) `npm audit --audit-level=high` termina con codice 1, quindi il job fallisce.

<a id="pipeline-python"></a>

## 5. Pipeline Python (pytest)

- **Proiezioni**: vettori noti (condivisi con Vitest in `tests/fixtures/geo-vectors.json`) + test di proprietà con hypothesis (andata/ritorno entro 1 mm).
- **Terreno**: DEM sintetici (piano orizzontale, piano inclinato, gradino) → quote attese, errore massimo della TIN, gonne presenti, nessuna fessura tra zone.
- **Edifici**: fixture OSM minime con casi limite (cortile interno, auto-intersezione, nodi duplicati, edificio senza tag di altezza, `building:levels` non numerico) → geometrie valide, altezze e fonte attese, base sotto il terreno, mesh chiusa.
- **Strade**: buffer della larghezza attesa, quota sopra il terreno di un offset costante.
- **Determinismo**: stessa esecuzione due volte → stessi hash.
- **Manifest**: validazione con il JSON Schema esportato da Zod.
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
| `uv run pytest` (in `pipeline/`) | Test della pipeline |
| `npm run verify` | Tutto ciò che fa la CI, in locale (prima di aprire una PR) |
