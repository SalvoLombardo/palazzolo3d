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

**Come**: file `*.test.ts` accanto al codice o in `tests/unit/`. Gli oggetti Three.js "matematici" (`Vector3`, `Matrix4`, `BufferGeometry`) funzionano in Node senza GPU e si testano normalmente.

**Soglie**: coverage minima 80% su `src/engine/geo`, `src/content/schema`, `src/engine/assets`, `src/engine/world`; nessuna soglia sul codice di sola presentazione.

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

- **Script di budget** (`scripts/check-budgets.ts`): pesi compressi (gzip/brotli) dei bundle JS/CSS per pagina, peso degli asset per zona, triangoli e texture dei GLB. Soglie in `budgets.json`, derivate da [performance.md](performance.md). Fallisce la CI se superate.
- **Lighthouse CI** sulla build statica: accessibilità ≥ 0,95 su tutte le pagine (= 1,0 sulle pagine non-3D), best practices ≥ 0,95, prestazioni ≥ 0,9 sulle pagine non-3D. Sulla pagina Esplora si verificano peso e tempi del guscio (FCP/LCP), non gli FPS.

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

## Comandi (previsti da M0)

| Comando | Cosa esegue |
|---|---|
| `npm test` | Vitest (unit) |
| `npm run test:e2e` | Playwright e2e + axe (locale) |
| `npm run test:visual` | Regressione visiva in Docker |
| `npm run test:visual:update` | Rigenera le immagini di riferimento in Docker |
| `npm run check:budgets` | Script di budget sulla build |
| `npm run content:check` | Validazione dei contenuti |
| `uv run pytest` (in `pipeline/`) | Test della pipeline |
| `npm run verify` | Tutto ciò che fa la CI, in locale (prima di aprire una PR) |
