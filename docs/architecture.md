# Architettura

> Stato: **proposta** in attesa di revisione. Le decisioni chiave sono negli [ADR](adr/README.md).
> I concetti di grafica 3D citati rimandano al [glossario](glossary-3d.md).

## Indice

1. [Principi](#1-principi)
2. [Vista di contesto](#2-vista-di-contesto)
3. [Struttura del repository](#3-struttura-del-repository)
4. [Strati e regole di dipendenza](#4-strati-e-regole-di-dipendenza)
5. [Il motore](#5-il-motore)
6. [Il modello del mondo: zone e layer](#6-il-modello-del-mondo-zone-e-layer)
7. [Modello dei contenuti](#modello-dei-contenuti)
8. [Segnaposto e sostituzione con modelli GLB](#8-segnaposto-e-sostituzione-con-modelli-glb)
9. [Navigazione e input](#9-navigazione-e-input)
10. [Interfaccia, overlay e accessibilità](#10-interfaccia-overlay-e-accessibilità)
11. [Internazionalizzazione](#internazionalizzazione)
12. [Build, CI e deploy](#12-build-ci-e-deploy)
13. [Come si aggiunge un nuovo luogo](#13-come-si-aggiunge-un-nuovo-luogo)
14. [Evoluzione futura](#14-evoluzione-futura)

---

## 1. Principi

1. **La più semplice architettura che funziona, progettata per crescere**: sito statico + CDN. Nessun server nel prototipo.
2. **Motore e contenuti separati**: il motore non sa nulla di Palazzolo; riceve un *manifest* di dati validato. Aggiungere un luogo = aggiungere dati e asset, non codice.
3. **Pagine HTML come canale primario e completo**: tutto ciò che si impara nella scena 3D è disponibile anche in pagine accessibili. Il 3D è un *miglioramento progressivo*.
4. **Dati non fidati per definizione**: ogni contenuto è validato in build e reso senza `innerHTML`.
5. **Risorse GPU con proprietario esplicito**: ogni oggetto che alloca memoria GPU ha un `dispose()` e qualcuno responsabile di chiamarlo.
6. **Budget misurati**: peso, draw call e memoria sono verificati automaticamente (vedi [performance.md](performance.md)).

## 2. Vista di contesto

```mermaid
flowchart LR
  subgraph Utenti
    T[Turisti]
    C[Cittadini]
    S[Scuole]
    AT[Utenti con tecnologie assistive]
  end

  subgraph Offline["Produzione (offline, sviluppatore)"]
    OSM[(OpenStreetMap<br/>Overpass API)]
    DEM[(DEM<br/>TINITALY / SITR)]
    PIPE[Pipeline dati<br/>Python]
    BL[Blender<br/>modelli monumenti]
    AP[Pipeline asset<br/>glTF Transform]
    CONT[Contenuti<br/>JSON + Markdown]
  end

  subgraph Repo["Repository GitHub"]
    CI[GitHub Actions<br/>lint · test · build · audit]
  end

  CDN[CDN / hosting statico<br/>HTML · JS · GLB · KTX2]

  OSM --> PIPE
  DEM --> PIPE
  PIPE -->|GLB terreno, edifici, strade<br/>+ manifest| Repo
  BL --> AP -->|GLB ottimizzati| Repo
  CONT --> Repo
  Repo --> CI -->|deploy| CDN
  CDN --> T & C & S & AT
```

Nel prototipo non esistono componenti a runtime oltre al CDN: tutto il lavoro "pesante" (proiezioni, estrusioni, compressione) avviene **prima**, in pipeline riproducibili.

## 3. Struttura del repository

Struttura prevista a fine M0. È un **unico pacchetto npm** più un progetto Python: un monorepo con workspace sarebbe prematuro; i confini tra moduli sono garantiti dal lint, non dalle cartelle. Gli import sono relativi, senza alias di percorso: motivazione in [`src/README.md`](../src/README.md).

```text
palazzolo3d/
├── src/
│   ├── engine/              # MOTORE 3D — nessun import da app/, content/, pages/, astro
│   │   ├── core/            # Engine, RenderLoop, Clock, EventBus, Lifecycle
│   │   ├── rendering/       # createRenderer (unico punto WebGL), QualityTier, PostFX
│   │   ├── camera/          # camera, controlli, transizioni, bookmark
│   │   ├── input/           # puntatore/touch/tastiera normalizzati
│   │   ├── assets/          # AssetManager: loader GLB/KTX2/meshopt, cache, refcount, dispose
│   │   ├── world/           # World, ZoneManager (streaming), layer
│   │   ├── procedural/      # segnaposto procedurali (chiese, campanili, arredi)
│   │   ├── picking/         # tocco sulla scena → raggio dalla camera (raycasting)
│   │   ├── poi/             # marcatori dei punti di interesse, selezione
│   │   ├── geo/             # conversioni UTM ↔ scena (funzioni pure)
│   │   ├── debug/           # pannello di debug e statistiche (caricato solo con ?debug)
│   │   └── index.ts         # API pubblica del motore (unico punto d'ingresso)
│   ├── app/                 # COLLANTE: legge i contenuti, crea l'Engine, gestisce l'overlay DOM
│   ├── content/
│   │   └── schema/          # schemi Zod (fonte di verità dei contratti dati)
│   ├── i18n/                # dizionari UI tipizzati (it, en) e utility
│   ├── components/          # componenti Astro (HTML accessibile)
│   ├── layouts/
│   ├── pages/               # rotte Astro: /[lang]/…
│   └── styles/
├── content/                 # DATI: nessun codice
│   ├── world.json           # origine della scena, zone, impostazioni globali
│   └── places/<slug>/       # place.json + it.md + en.md + immagini
├── public/                  # file serviti così come sono
│   ├── models/              # GLB ottimizzati (monumenti)
│   ├── world/               # generati dalla pipeline: manifest.json + terrain/, buildings/, roads/<zona>.glb
│   └── _headers             # header HTTP di sicurezza
├── schemas/                 # JSON Schema esportati da Zod (letti dalla pipeline Python)
├── assets-src/              # sorgenti degli asset (.blend, texture originali) — Git LFS
├── pipeline/                # progetto Python (uv): OSM + DEM → GLB + manifest
├── blender/                 # script bpy (export standard, generatori di facciate)
├── scripts/                 # script Node: ottimizzazione asset, budget, export schemi
├── tools/                   # immagini Docker di strumenti esterni (KTX-Software per le texture KTX2)
├── tests/
│   ├── unit/                # Vitest
│   ├── e2e/                 # Playwright: flussi, axe
│   ├── visual/              # Playwright: screenshot della scena
│   └── fixtures/            # dati condivisi TS/Python (es. vettori di test geo)
├── docs/
└── .github/workflows/
```

## 4. Strati e regole di dipendenza

```mermaid
flowchart TD
  PAGES["pages/ · components/ · layouts/<br/>(Astro, HTML statico)"]
  APP["app/<br/>bootstrap viewer, overlay DOM, routing ↔ scena"]
  ENGINE["engine/<br/>rendering, camera, input, asset, mondo"]
  SCHEMA["content/schema/<br/>tipi e validazione"]
  I18N["i18n/"]
  THREE[(three)]
  DATA[("content/ · public/world/<br/>dati")]

  PAGES --> APP
  PAGES --> SCHEMA
  PAGES --> I18N
  APP --> ENGINE
  APP --> SCHEMA
  APP --> I18N
  ENGINE --> THREE
  SCHEMA -. valida .-> DATA
```

Regole (verificate in CI con `no-restricted-imports` di ESLint):

| Modulo | Può importare | Non può importare |
|---|---|---|
| `engine/` | `three`, `three/addons`, moduli interni di `engine/` | `app/`, `content/`, `pages/`, `i18n/`, `astro:*`, qualsiasi accesso al DOM fuori da `engine/input` e dal canvas ricevuto |
| `app/` | `engine/index.ts` (solo API pubblica), `content/schema`, `i18n` | moduli interni del motore (`engine/assets/...` ecc.) |
| `pages/`, `components/` | `app/` (solo il punto di ingresso del viewer), `content/schema`, `i18n` | `engine/` direttamente |

Il motore definisce **i propri tipi di input** (es. `EngineWorldDescriptor`); è `app/` che traduce i contenuti validati in quei tipi. Così lo schema dei contenuti può evolvere (es. per un CMS) senza toccare il motore, e il motore può essere riusato per un altro borgo.

## 5. Il motore

### 5.1 Moduli e responsabilità

| Modulo | Responsabilità | Concetti 3D (glossario) |
|---|---|---|
| `core/Engine` | Crea e possiede i sottosistemi; espone l'API pubblica; orchestra `init` / `dispose` | [scene graph](glossary-3d.md#scene-graph) |
| `core/RenderLoop` | Un solo `requestAnimationFrame`; calcola `dt`; chiama `update(dt)` dei sottosistemi e poi `render`; **renderizza solo quando serve** (rendering on demand) per risparmiare batteria | [render loop](glossary-3d.md#render-loop) |
| `core/EventBus` | Eventi tipizzati tra sottosistemi e verso `app/` (`poi:selected`, `zone:loaded`, `quality:changed`) | — |
| `rendering/createRenderer` | Unico punto che crea il `WebGLRenderer`; imposta color management, tone mapping, pixel ratio | [renderer](glossary-3d.md#renderer), [pixel ratio](glossary-3d.md#device-pixel-ratio) |
| `rendering/RendererSubsystem`, `rendering/ViewportSubsystem` | Ciclo di vita del renderer; osservazione delle dimensioni del canvas (`ResizeObserver`) → pixel ratio limitato, dimensioni del renderer, aspetto della camera, nuovo frame | [pixel ratio](glossary-3d.md#device-pixel-ratio), [camera](glossary-3d.md#camera) |
| `rendering/QualityTier` | Sceglie e adatta a runtime ombre, pixel ratio, distanza di vista in base ai frame misurati | [ombre](glossary-3d.md#ombre-e-shadow-map) |
| `camera/` | `PerspectiveCamera` (`createCamera`); navigazione in orbita (`CameraControlsSubsystem`, `OrbitControls` di Three.js, [ADR-0007](adr/0007-controlli-della-camera.md)) con vincoli (distanza, angolo polare, bersaglio entro il luogo: niente camera sotto il suolo), inerzia, transizioni animate tra *bookmark* (`transition.ts`; taglio netto con `prefers-reduced-motion` o in modalità deterministica); viste come dati (`cameraView.ts`) | [camera](glossary-3d.md#camera), [frustum](glossary-3d.md#frustum-e-frustum-culling) |
| `input/` | Normalizza tastiera e interfaccia in azioni della camera (`CameraAction`: `orbit`, `pan`, `zoom`) eseguite da `Engine.perform()` con gli stessi limiti dei gesti; `cameraActionForKey` (funzione pura) traduce i tasti. Mouse e touch restano a `OrbitControls` (ADR-0007). `[` e `]` non sono qui ma in `app/` (`tourStepForKey`): cambiano luogo, e i luoghi sono contenuti (ADR-0020) | — |
| `assets/` | `AssetManager`: cache per URL con **reference counting** (handle con `release()`; all'ultimo rilascio le risorse GPU si liberano subito; `dispose()` libera anche ciò che è in caricamento), loader iniettato. `gltf.ts`: `GLTFLoader` con meshopt e KTX2, worker del decoder Basis servito come file proprio ([ADR-0008](adr/0008-caricamento-degli-asset.md)); `instantiateModel` crea copie che condividono geometrie e texture. `disposeObject.ts`: libera geometrie, materiali e texture di un sottoalbero | [glTF](glossary-3d.md#gltf-e-glb), [meshopt e KTX2](glossary-3d.md#compressione-meshopt-e-ktx2), [dispose](glossary-3d.md#dispose) |
| `world/zoneStreaming`, `world/ZoneManager` | Streaming delle zone (M2.5, [ADR-0012](adr/0012-streaming-delle-zone.md)): `ZoneStreamer` (logica pura) decide quali zone servono in base alla distanza della camera dalla loro scatola, con un raggio di caricamento e uno di scaricamento più grande (isteresi); `zoneManager` carica in parallelo i file di tutti i layer della zona tramite l'`AssetManager` (la zona va in scena solo quando sono arrivati tutti, M3.6, [ADR-0016](adr/0016-layer-delle-zone-nel-motore.md)), mette in scena i layer secondo il loro tipo (`terrain`, `solid`, `draped`), scarica le zone lontane e annulla all'arrivo i caricamenti non più necessari; all'avvio attende le zone vicine alla camera iniziale; eventi verso `app/` con una callback | [streaming delle zone](glossary-3d.md#streaming-delle-zone), [LOD](glossary-3d.md#lod) |
| `world/environment` | Luci (emisferica + sole), sfondo e nebbia, comuni a ogni scena (M2.4.1). Da M5.2 ricevono i valori dall'app (`EnvironmentSettings`: sole per azimut ed elevazione, gradiente del cielo come texture equirettangolare, nebbia lineare del colore dell'orizzonte); quelli di Palazzolo stanno in `app/explore/atmosphere.ts` ([ADR-0021](adr/0021-luce-cielo-e-nebbia.md)) | [luci](glossary-3d.md#luci), [cielo e nebbia](glossary-3d.md#cielo-e-nebbia) |
| `world/terrainLayer` | Layer del terreno di una zona (M2.4.1; da M2.5 sincrono, `placeTerrain`): mette in scena una copia del GLB già arrivato, già in coordinate di scena, e ne registra la superficie nella quota del suolo; il suo `dispose()` la ritira. Il caricamento è del `ZoneManager` | [glTF](glossary-3d.md#gltf-e-glb), [TIN](glossary-3d.md#tin) |
| `world/groundHeight` | Quota del suolo sotto un punto (M2.4.2): i layer di terreno registrano i triangoli della superficie, la camera la usa per restare almeno 2 m sopra i pendii | [quota del suolo](glossary-3d.md#quota-del-suolo) |
| `world/testScene` | Scena di prova (M1.3): piano, quattro solidi e un cono che indica il nord; dal M1.6 anche un modello GLB compresso (il pilastro di prova). Da M2.4.1 resta per gli e2e del motore (`?scene=test`) | [mesh](glossary-3d.md#mesh-geometria-materiale) |
| `world/modelLayers` | Layer fatti di modelli pronti (M3.6, [ADR-0016](adr/0016-layer-delle-zone-nel-motore.md)): `placeSolid` mette in scena la copia dell'intero modello, nodi compresi (la scala della quantizzazione sta sul nodo); `placeDraped` fa lo stesso con una copia dei materiali spostata verso la camera (`polygonOffset`), posseduta e liberata dal layer. Il motore conosce solo il trattamento; `app/` decide che gli edifici sono `solid` e le strade `draped`. In futuro monumenti e arredi (instancing) | [quantizzazione](glossary-3d.md#quantizzazione), [z-fighting](glossary-3d.md#depth-buffer-e-z-fighting), [instancing](glossary-3d.md#instancing) |
| `procedural/` | Genera segnaposto low-poly da parametri (chiesa barocca, campanile, fontana) | [geometria](glossary-3d.md#mesh-geometria-materiale) |
| `picking/` | `PickingSubsystem` (M4.5.1, [ADR-0020](adr/0020-punti-di-interesse-e-percorso-di-visita.md)): distingue un tocco (al massimo 6 px di movimento, tasto principale, un solo dito) da un trascinamento della camera e passa il punto toccato, in coordinate normalizzate, all'`Engine`, che lancia il raggio dalla camera | [raycasting](glossary-3d.md#raycasting) |
| `poi/` | `PoiMarkers` (M4.5.1): un marcatore per POI, sprite di 28 px fissi sopra a tutto, con una texture e due materiali condivisi (normale, selezionato); intersezione con il raggio, selezione, `dispose`. `poiLayer.ts`: posizione dei POI di una zona dal sistema del monumento, montati e smontati con la zona | [sprite e billboard](glossary-3d.md#sprite-e-billboard), [raycasting](glossary-3d.md#raycasting) |
| `geo/` | `utmToScene`, `sceneToUtm`, `azimuthToYaw`, `modelYaw` (modelli rivolti a +Z), `azimuthToDirection` — funzioni pure, stessi vettori di test della pipeline Python (M2.1) | [sistema di coordinate](glossary-3d.md#sistema-di-coordinate) |
| `debug/` | Pannello di debug proprio ([ADR-0009](adr/0009-pannello-di-debug.md)): FPS, durata del frame, draw call, triangoli, memoria GPU, modelli in cache, inquadratura, rendering continuo. `loadDebugPanel` lo carica con un import dinamico solo con `?debug`; lo script di budget verifica che resti nel suo chunk | [draw call](glossary-3d.md#draw-call), [render loop](glossary-3d.md#render-loop) |

### 5.2 Ciclo di vita

Ogni sottosistema implementa la stessa interfaccia minima (`src/engine/core/Subsystem.ts`, M1.1):

```ts
interface Subsystem {
  readonly name: string;
  /** Alloca risorse. Può essere asincrono (caricamenti). */
  init?(): void | Promise<void>;
  /** Avanza di dt secondi; true = "sto ancora animando, servono altri frame". */
  update?(dtSeconds: number): boolean;
  /** Libera TUTTE le risorse GPU e gli event listener. Idempotente, regge un init fallito. */
  dispose(): void;
}
```

Regole del ciclo di vita (`SubsystemGroup`, testate in `SubsystemGroup.test.ts`):

- `init` in ordine di registrazione, uno alla volta (anche se asincroni);
- se un `init` fallisce si distruggono il sottosistema fallito e quelli già pronti, poi l'errore risale all'`Engine`, che si chiude;
- se `dispose()` arriva durante l'inizializzazione (l'utente lascia la pagina mentre carica), l'inizializzazione si interrompe senza emettere `ready`; se il sottosistema in corso fallisce proprio per la chiusura (es. caricamento interrotto) viene comunque distrutto, e `Engine.init()` si conclude senza errore;
- i sottosistemi aggiuntivi si passano all'`Engine` come **factory** (`SubsystemFactory`): funzioni che ricevono un `EngineContext` (scena, camera, cache dei modelli `assets`, `invalidate()`) e restituiscono il sottosistema. Scena e camera nascono con l'`Engine`, quindi chi lo usa dichiara *cosa* aggiungere e l'`Engine` decide *quando* costruirlo; renderer e loop restano interni;
- l'opzione `deterministic` (modalità test) congela il tempo (`dt = 0` a ogni frame) e fissa il device pixel ratio a 1: stessi pixel su ogni macchina e in ogni esecuzione ([testing.md §3](testing.md#3-regressione-visiva));
- dopo ogni frame disegnato l'`Engine` emette `rendered`: `app/` lo usa per marcare il canvas con `data-ready` solo quando la scena si vede davvero;
- il valore restituito da `update` alimenta il **rendering on demand** del `RenderLoop`: si ridisegna solo se qualcuno anima o ha chiamato `invalidate()`; con la pagina nascosta il loop è fermo.

`Engine.dispose()` ferma il loop, svuota la cache dei modelli (mentre il renderer è ancora vivo), chiama `dispose()` dei sottosistemi in ordine inverso rispetto all'inizializzazione, emette `disposed` e rimuove tutti i listener del bus. I contatori del renderer (`Engine.renderStats`: geometrie e texture sulla GPU, draw call, triangoli) servono al test di memoria `tests/e2e/memory.spec.ts`: dieci cicli carica/scarica di un modello devono riportarli ai valori iniziali.

### 5.3 Avvio della pagina "Esplora"

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant P as Pagina Astro (HTML)
  participant A as app/viewer
  participant E as Engine
  participant AM as AssetManager
  participant ZM as ZoneManager

  B->>P: GET /it/esplora/
  P-->>B: HTML + CSS + schermata di caricamento accessibile
  B->>A: import dinamico del viewer (solo se WebGL2 disponibile)
  A->>A: legge manifest del mondo (JSON validato in build)
  A->>E: new Engine(canvas, descriptor, options)
  E->>E: init renderer, camera, input, loop
  E->>ZM: posizione iniziale camera (bookmark o deep link)
  ZM->>AM: carica le zone iniziali (terreno, strade, edifici in parallelo)
  AM-->>ZM: risorse pronte (una zona entra in scena intera)
  ZM-->>E: zone:loaded
  E-->>A: evento "ready" (+ attributo data-ready sul canvas)
  A->>B: nasconde il caricamento, annuncia "Scena pronta" (live region)
  loop ogni frame (solo se qualcosa cambia)
    E->>E: update(dt) sottosistemi → render
  end
```

Se WebGL2 non è disponibile (o l'utente lo preferisce), la pagina porta alla versione testuale: nessun vicolo cieco. Oggi (M1.8) contiene la descrizione della scena e il link alla home; con i dati dei luoghi (M4.2) e le pagine non-3D (M6.3) conterrà l'elenco dei luoghi con i link alle loro pagine.

Implementazione attuale (M1.3), in `src/app/explore/`:

- `boot.ts` è l'unico JavaScript iniziale della pagina (≈ 1,5 KiB gzip) e non importa nulla del motore; controlla WebGL2 (`webgl.ts`, con un canvas temporaneo il cui contesto viene subito rilasciato) e solo allora scarica `viewer.ts` con un import dinamico: Three.js arriva in quel chunk separato;
- `session.ts` gestisce il ciclo di vita della vista e le gare (pagina chiusa durante il download o l'avvio: il viewer arrivato in ritardo viene liberato, niente stato "pronto"); segnala i due passi del caricamento (`engine`: download del viewer; `scene`: avvio del motore e modelli). Il progresso è per passi, non per byte: il browser non dà la percentuale di un `import()`;
- `status.ts` mostra stato e passo (`<progress>` nativo, `aria-current="step"`) e copia lo stesso testo nella regione `role="status"`, letta dai lettori di schermo (M1.8);
- lo stato è esposto come `data-state` (`loading`, `ready`, `unsupported`, `error`) sul contenitore, che mostra il messaggio corrispondente già presente nell'HTML (testi tradotti nella pagina, mai costruiti in JavaScript);
- su `pagehide` il motore viene liberato; su `pageshow` da bfcache viene ricreato;
- la scena è il terreno delle zone (M2.4.1, `scenes.ts`): il manifest del mondo è importato nel chunk del viewer, già convalidato in build dalla pagina (`parseWorldManifest`), e diventa l'elenco delle zone (`worldZones`: scatola e GLB del terreno) per lo `zoneManager`, con i raggi di streaming del mondo (1100/1300 m, M2.5); il viewer tiene l'elenco delle zone in scena dagli eventi; `?scene=test` mostra invece la scena di prova del motore.

## 6. Il modello del mondo: zone e layer

Il mondo è diviso in **zone**: aree geografiche (tipicamente una per piazza, più segmenti per il Corso) con un proprio insieme di file. Una zona contiene **layer**:

| Layer | Origine | Forma in scena |
|---|---|---|
| `terrain` | DEM → pipeline | 1 mesh TIN per zona (con "gonne" sui bordi per evitare fessure tra zone) |
| `buildings` | OSM → pipeline | geometrie unite per zona e per materiale (poche draw call) |
| `roads` | OSM → pipeline | nastri drappeggiati sul terreno |
| `monuments` | contenuti + Blender | GLB del monumento **o** segnaposto procedurale |
| `props` | contenuti/OSM | lampioni, panchine, alberi con `InstancedMesh` |

```mermaid
stateDiagram-v2
  [*] --> Unloaded
  Unloaded --> Loading: camera entra nel raggio di caricamento
  Loading --> Loaded: risorse pronte
  Loading --> Unloaded: camera esce prima del completamento (annulla)
  Loaded --> Visible: camera nel raggio di visibilità
  Visible --> Loaded: camera esce dal raggio di visibilità
  Loaded --> Unloading: camera oltre il raggio di scaricamento (isteresi)
  Unloading --> Unloaded: dispose() completato
```

Il raggio di scaricamento è **maggiore** del raggio di caricamento (isteresi): chi si muove avanti e indietro al confine non provoca carica/scarica continui. Nel prototipo (3 zone piccole) tutte le zone potrebbero stare in memoria insieme; lo streaming esiste comunque, perché il prodotto completo ne avrà bisogno e va testato da subito.

Attuazione (M2.5, [ADR-0012](adr/0012-streaming-delle-zone.md)): la distanza si misura dalla posizione della camera alla scatola della zona (quota compresa). Gli stati sono `unloaded`, `loading`, `loaded` e `failed`; *Visible* non è uno stato del gestore, perché ciò che è fuori dall'inquadratura lo scarta già il frustum culling di Three.js. Un download non si interrompe: se la camera si allontana prima dell'arrivo, il modello torna alla cache appena arriva, senza entrare in scena; se torna indietro, si riusa il download in corso.

Il **manifest del mondo** (`public/world/manifest.json`) elenca zone, bounding box in coordinate di scena, file per layer con hash e dimensioni, fonti dei dati e versione della pipeline. Ogni zona ha sempre il layer `terrain`; i layer `buildings` (M3.3, [ADR-0013](adr/0013-estrusione-degli-edifici.md)) e `roads` (M3.5, [ADR-0015](adr/0015-strade-drappeggiate.md)) solo se la zona ne ha, e la scatola della zona contiene anche quelli. I GLB degli edifici sono quantizzati e compressi con meshopt ([ADR-0014](adr/0014-compressione-dei-glb-del-mondo.md)): il motore li decodifica con il decoder che ha già per i modelli. Lo genera la pipeline (`palazzolo-pipeline build`, M2.3.3) ed è validato da `WorldManifestSchema` (`src/content/schema/worldManifest.ts`) sia in Python sia in TypeScript ([ADR-0011](adr/0011-output-della-pipeline.md)).

I percorsi dei file sono sempre relativi al manifest e non possono contenere URL, percorsi assoluti o `..`: il motore li risolve accanto al manifest e non può essere indotto a caricare risorse di terzi.

## Modello dei contenuti

Schemi Zod in `src/content/schema/` (M4.1, [ADR-0017](adr/0017-modello-dei-contenuti-dei-luoghi.md)); controllo con `npm run content:check`.

```mermaid
classDiagram
  class World {
    +origin: UtmPoint + elevation
    +aoi: UtmBounds
    +zones: Zone[]
  }
  class Zone {
    +id: slug
    +bounds: UtmBounds
  }
  class Place {
    +slug: slug
    +zone: Zone.id
    +order: int
    +location: UtmPoint
    +osm?: "way/123"
    +bookmarks: CameraBookmark[1..]
    +pois: Poi[]
  }
  class PlaceText {
    +title, summary
    +pois: id → title, description
    +images: file, alt, credit?
    +body: Markdown senza HTML
  }
  class Poi {
    +id: slug
    +kind: monument / detail / viewpoint
    +position: monument offset | map point
  }
  class MonumentRef {
    +assetId: slug
    +osm?: edificio OSM sostituito
    +anchor: UtmPoint
    +headingDeg: 0–360
    +placeholder: PlaceholderSpec
  }
  class PlaceholderSpec {
    +kind: church-baroque
    +width, depth, facadeHeight, orders
    +dome?, bellTower?
  }
  class CameraBookmark {
    +id: slug
    +position: scena [x, y, z]
    +target: scena [x, y, z]
    +visualTest?: boolean
  }

  World "1" --> "*" Zone
  Zone "1" --> "*" Place
  Place "1" --> "1 per lingua" PlaceText
  Place "1" --> "*" Poi
  Place "1" --> "0..1" MonumentRef
  MonumentRef --> PlaceholderSpec
  Place "1" --> "1..*" CameraBookmark
```

Due sistemi di coordinate, ciascuno dove serve: **UTM 33N** per ciò che sta sulla mappa (luogo, ancoraggio del monumento, punti di vista), **coordinate di scena** per le inquadrature, che si copiano dal pannello di debug. I punti di interesse sui monumenti sono nello **spazio locale** del monumento (`[destra, su, avanti]` guardando la facciata), quindi lo seguono se se ne corregge la posizione.

Esempio (dalla fixture dei test, `tests/fixtures/content-check/`), `content/places/<slug>/place.json`:

```json
{
  "$schema": "../../../schemas/place.schema.json",
  "slug": "chiesa-madre",
  "zone": "piazza",
  "order": 1,
  "location": { "easting": 500000, "northing": 4100000 },
  "osm": "way/123",
  "monument": {
    "assetId": "chiesa-madre",
    "anchor": { "easting": 500010, "northing": 4100020 },
    "headingDeg": 180,
    "placeholder": {
      "kind": "church-baroque",
      "width": 18,
      "depth": 40,
      "facadeHeight": 24,
      "orders": 2,
      "bellTower": { "height": 32, "position": "left" }
    }
  },
  "bookmarks": [{ "id": "arrival", "position": [0, 20, 60], "target": [10, 8, -20], "visualTest": true }],
  "pois": [
    { "id": "portale", "kind": "detail", "position": { "frame": "monument", "offset": [0, 3, 0.5] } }
  ]
}
```

I testi stanno in `it.md` / `en.md`: frontmatter YAML (`title`, `summary`, `pois` con nome e descrizione di ogni punto di interesse, `images` con `alt` obbligatorio) e corpo Markdown senza HTML grezzo. `place.json` non contiene testi: una lingua nuova è un file nuovo per luogo. Validazione e regole in [ADR-0004](adr/0004-contenuti-data-driven-validati-da-schema.md) e [ADR-0017](adr/0017-modello-dei-contenuti-dei-luoghi.md).

## 8. Segnaposto e sostituzione con modelli GLB

Obiettivo: quando un modello Blender è pronto, lo si mette nella cartella giusta e il sito lo usa **senza modifiche al codice**.

```mermaid
flowchart LR
  BLEND["assets-src/monuments/san-sebastiano.blend"] -->|blender/scripts/export_monument.py| RAW["GLB grezzo"]
  RAW -->|npm run assets:build<br/>validazione + gltfpack + KTX2 + meshopt + budget| OPT["public/models/san-sebastiano.glb"]
  OPT --> MAN["manifest degli asset<br/>(modulo virtuale, generato in build)"]
  MAN --> APP["app/ → descrittore del mondo"]
  APP --> ENG{"Engine: assetId<br/>presente nel manifest?"}
  ENG -->|sì| GLB["carica GLB"]
  ENG -->|no| PH["genera segnaposto procedurale<br/>da PlaceholderSpec"]
```

- Il **manifest degli asset** è generato in build elencando i file in `public/models/` con hash, peso e numero di triangoli: il motore sa *prima* di fare richieste se un modello esiste (niente 404 in console, niente eccezioni alla CSP).
- Segnaposto e modello condividono lo stesso **punto di ancoraggio** e lo stesso **azimut**: il modello Blender va modellato con l'origine nel punto di ancoraggio (convenzioni in [asset-pipeline.md](asset-pipeline.md)).
- Durante il caricamento del GLB si mostra il segnaposto, poi lo si sostituisce (e se ne chiama `dispose()`).

**Stato (M4.3, [ADR-0018](adr/0018-segnaposto-procedurali-dei-monumenti.md))**: esiste il ramo "segnaposto".

- L'app passa al motore, per ogni zona, i `WorldMonument` dei suoi luoghi: ancoraggio già in coordinate di scena, azimut e parametri del segnaposto (`src/app/explore/scenes.ts`).
- Il `ZoneManager` li mette in scena dopo i layer (`src/engine/world/monumentLayer.ts`):
  - la geometria nasce nello spazio locale del modello: facciata verso +Z come un glTF, origine al centro della base della facciata;
  - `modelYaw` la gira verso l'azimut, e la quota del suolo dà l'altezza dell'ancoraggio e la fondazione.
- La pipeline toglie dal layer `buildings` l'edificio OSM indicato in `monument.osm`, perché non resti un doppione sotto il monumento.

**Stato (M4.4, [ADR-0019](adr/0019-sostituzione-dei-segnaposto-con-modelli-glb.md))**: esiste anche il ramo "modello".

- Il manifest è il modulo virtuale `virtual:palazzolo/asset-manifest`. Lo genera il plugin Vite in `scripts/lib/asset-manifest.ts` dai file di `public/models/`; in `npm run dev` la cartella è osservata.
- L'app dà a ogni monumento con un GLB il suo `modelUrl`, con l'impronta come parametro di versione (`?v=`).
- Nel motore, il nodo `monument-<id>` porta posizione e azimut:
  - contiene subito il segnaposto, poi il modello caricato con `AssetManager`, e solo allora il segnaposto viene liberato;
  - se il modello fallisce resta il segnaposto, e il `ZoneManager` emette `model-failed`;
  - la prontezza iniziale aspetta i modelli delle zone iniziali.
- La scena di prova copre i due rami: `test-pillar` ha un GLB, `test-chapel` no. `describeMonuments` dice cosa mostra ciascuno.
- `npm run assets:build` porta gli export di Blender (`assets-src/exports/`) in `public/models/`: [asset-pipeline.md](asset-pipeline.md#ottimizzazione-automatica).

## 9. Navigazione e input

Modalità previste (libreria dei controlli: [ADR-0007](adr/0007-controlli-della-camera.md)):

1. **Orbita attorno al luogo** (prototipo): rotazione, zoom e pan vincolati attorno al monumento corrente. Intuitiva su touch (un dito ruota, due dita zoom/pan).
2. **Salto tra luoghi e POI**: pulsanti "precedente/successivo" ed elenco luoghi; transizione animata della camera lungo il Corso (o taglio netto con `prefers-reduced-motion`). È anche la modalità **completamente utilizzabile da tastiera**.
3. **Passeggiata a livello strada** (prodotto completo): camera in prima persona con collisione sul terreno.

Implementazione attuale (M1.4):

- l'`Engine` riceve `camera: { view, constraints }` (inquadratura iniziale e limiti, tuple di numeri come i bookmark dei contenuti) e crea il sottosistema dei controlli; espone `goTo(view, { animate })` e `cameraView`;
- gesti: un dito / tasto sinistro ruota, due dita / tasto destro sposta (pan parallelo al suolo), pizzico / rotella avvicina. `OrbitControls` imposta `touch-action: none` sul canvas (via CSSOM, compatibile con la CSP): sul canvas il dito muove la scena e non la pagina, che resta scorrevole dalle zone fuori dalla scena;
- i limiti valgono anche per i salti programmatici: un bookmark fuori dai limiti viene riportato dentro;
- rendering on demand: `change` dei controlli → `invalidate()`; con l'inerzia `update(dt)` chiede frame finché la camera scivola, poi il loop si ferma. Un gesto dell'utente interrompe una transizione in corso;
- la preferenza `prefers-reduced-motion` è letta dalla piattaforma a ogni uso (`EnginePlatform.prefersReducedMotion`): niente inerzia, salti istantanei;
- pulsanti HTML delle inquadrature (`data-bookmark`) collegati da `app/` a `engine.goTo()`; percorso rettilineo tra le inquadrature (con gli edifici veri si valuterà un arco).

Scorciatoie da tastiera (M1.5, attive solo con la scena a fuoco): frecce per orbitare, Maiusc + frecce o W A S D per spostarsi, `+`/`-` zoom, `?` aiuto, `[`/`]` luogo precedente/successivo (M4.5.3; accettati anche con Option e AltGr, con cui si scrivono sulle tastiere italiane). Previste: `Esc` chiude la scheda del POI (M6). Elencate nella finestra di aiuto accessibile (`<dialog>` nativo, `src/app/explore/help.ts`). La mappatura tasti → azioni sta nel motore (`input/keyboard.ts`), l'ascolto degli eventi in `app/` (`viewer.ts`), che sa quale elemento della pagina ha il focus.

Percorso di visita (M4.5, [ADR-0020](adr/0020-punti-di-interesse-e-percorso-di-visita.md)):

- **meccanismo nel motore**: un tocco su un marcatore seleziona il POI ed emette `poi:selected` con il suo id (`<luogo>/<poi>`); l'API offre `selectPoi` (senza evento), `poiPosition`, `screenPosition` e `goTo`;
- **politica nell'app** (`src/app/explore/tour.ts`, classe `Tour`): un luogo porta alla sua prima inquadratura; un POI si guarda dalla direzione dell'inquadratura d'arrivo, a una distanza per tipo (70 m monumento, 30 m dettaglio, 20 m belvedere); se la sua zona non è in scena si va al luogo e il POI si raggiunge all'arrivo della zona;
- precedente/successivo girano ad anello; clic sul marcatore, pulsanti dell'elenco e tasti passano dalle stesse regole.

## 10. Interfaccia, overlay e accessibilità

- L'overlay (schede POI, pulsanti, aiuto) è **HTML normale** sopra il canvas, non disegnato nella scena: è accessibile, traducibile e stilizzabile con CSS.
- Il canvas ha un'etichetta descrittiva; accanto esiste un **DOM parallelo** con l'elenco dei POI visibili come pulsanti reali (focus, ruolo, nome): selezionare un pulsante sposta la camera e viceversa. Da M4.5 è la sezione "Percorso di visita" sotto la scena: generata in build con i nomi dei testi dei luoghi, collegata da `src/app/explore/tourView.ts`, che scrive solo attributi (`aria-current="step"` sul luogo, `aria-pressed` sul POI, `hidden` sugli elenchi degli altri luoghi) e gli annunci.
- Cambi di stato importanti (scena pronta, luogo raggiunto, scheda aperta) annunciati da una *live region* `aria-live="polite"`.
- Le schede POI sono costruite con API DOM (`textContent`, `createElement`) da dati già validati, oppure contengono HTML **generato e sanificato in build** dalle pagine statiche; mai `innerHTML` con stringhe provenienti dai contenuti.
- Ogni scheda ha un link "Leggi la pagina completa" verso la versione non-3D.

Dettagli in [accessibility.md](accessibility.md).

## Internazionalizzazione

- Lingue iniziali: **it** (predefinita) ed **en**. Rotte prefissate: `/it/…`, `/en/…`; la radice `/` porta alla versione italiana e offre il collegamento all'inglese (nessun redirect automatico basato sul browser: è prevedibile e accessibile).
- Rotte previste:

| Pagina | Italiano | Inglese |
|---|---|---|
| Home | `/it/` | `/en/` |
| Esplora in 3D | `/it/esplora/` | `/en/explore/` |
| Elenco luoghi | `/it/luoghi/` | `/en/places/` |
| Luogo | `/it/luoghi/<slug>/` | `/en/places/<slug>/` |
| Crediti e attribuzioni | `/it/crediti/` | `/en/credits/` |
| Privacy | `/it/privacy/` | `/en/privacy/` |
| Dichiarazione di accessibilità | `/it/accessibilita/` | `/en/accessibility/` |

- **Percorsi**: `src/i18n/routes.ts` (`ROUTES`, `localePath`, `routeAlternates`) è l'unica fonte degli slug tradotti, usata da pagine, link e `hreflang`; il compilatore pretende uno slug per ogni lingua. Le pagine con slug tradotto usano due parametri di rotta (es. `src/pages/[lang]/[explore].astro`) e generano solo le coppie valide.
- **Stringhe dell'interfaccia**: `src/i18n/it.ts` è il dizionario di riferimento; `en.ts` deve avere esattamente le stesse chiavi (`satisfies Record<keyof typeof it, string>`): il compilatore segnala le traduzioni mancanti.
- **Contenuti**: un file per lingua per ogni luogo; la validazione fallisce se manca una lingua obbligatoria.
- Il motore **non contiene testo** visibile: riceve etichette già tradotte da `app/`.
- Nuove lingue: aggiungere il codice in configurazione, il dizionario UI e i file di contenuto. Nessuna modifica al motore.

## 12. Build, CI e deploy

```mermaid
flowchart LR
  PR[Pull request] --> L[lint + typecheck]
  L --> U[unit test<br/>Vitest · pytest]
  U --> V[validazione contenuti<br/>+ schemi aggiornati]
  V --> B[build Astro]
  B --> BUD[budget peso<br/>bundle + asset]
  B --> E2E[e2e + axe<br/>Playwright]
  B --> VIS[regressione visiva<br/>Playwright Docker]
  B --> LH[Lighthouse CI]
  L --> AUD[npm audit · pip-audit<br/>zizmor · secret scan]
  BUD & E2E & VIS & LH & AUD --> PREV[deploy anteprima]
  PREV --> MERGE[merge su main] --> PROD[deploy produzione]
```

Dettagli in [testing.md](testing.md), [security.md](security.md) e [contributing.md](contributing.md).

## 13. Come si aggiunge un nuovo luogo

1. Se il luogo è in un'area non coperta, aggiungere la **zona** in `content/world.json` (bounding box) e rieseguire la pipeline dati (`uv run palazzolo-pipeline build --zone <id>`).
2. Creare `content/places/<slug>/` con `place.json` (posizione, segnaposto, bookmark, POI), `it.md`, `en.md`, immagini con testo alternativo.
3. `npm run content:check` — validazione schema, traduzioni, riferimenti.
4. (Facoltativo, anche dopo) modellare il monumento in `assets-src/monuments/<asset-id>.blend`, esportarlo con `blender/scripts/export_monument.py` ed eseguire `npm run assets:build`: il GLB finisce in `public/models/` e sostituisce il segnaposto.
5. Aggiungere un'inquadratura di test visivo per il luogo (un bookmark marcato `"visualTest": true`) e generare il riferimento con `npm run test:visual:update`.

Nessun passaggio richiede di modificare `src/engine/`.

## 14. Evoluzione futura

```mermaid
flowchart TB
  subgraph Oggi["Prototipo"]
    S1[Sito statico + CDN]
  end
  subgraph Prodotto["Prodotto"]
    CMS[CMS headless<br/>redazione contenuti]
    BUILD[Build automatica<br/>su pubblicazione]
    AUDIO[Audioguide<br/>file audio + trascrizioni]
    TOUR[Tour guidati<br/>sequenze di bookmark]
    AN[Analytics cookieless<br/>self-hosted UE]
    API[API leggera<br/>FastAPI · facoltativa]
  end
  subgraph Infra["Infrastruttura"]
    AWS[AWS S3 + CloudFront<br/>eu-south-1, IaC]
  end
  S1 --> CMS --> BUILD --> S1
  S1 --> AUDIO
  S1 --> TOUR
  S1 -.-> AN
  S1 -.-> API
  S1 --> AWS
```

| Evoluzione | Impatto sull'architettura |
|---|---|
| **Nuovi luoghi e zone** | Solo dati e asset (§13). |
| **Più lingue** | Configurazione + dizionari + contenuti. |
| **CMS headless** (es. Directus, Strapi, Decap) | Il CMS produce contenuti conformi agli stessi schemi; un *loader* Astro li legge in build, oppure il CMS committa file nel repository (approccio git-based, più semplice). Il motore non cambia. |
| **Tour guidati** | Nuovo tipo di contenuto `Tour` (sequenza di bookmark + testi/audio); il motore espone già le transizioni tra bookmark. |
| **Audioguide** | File audio statici con trascrizione obbligatoria (accessibilità); player HTML nell'overlay. |
| **Analytics** | Solo cookieless, self-hosted in UE, previa valutazione privacy con il Comune; caricato con CSP aggiornata. |
| **Backend** (es. FastAPI per CMS self-hosted, feedback accessibilità, analytics) | Requisiti di sicurezza già fissati in [security.md](security.md#requisiti-per-un-futuro-backend): autenticazione forte per l'area redazionale, rate limiting, validazione input, OWASP Top 10/ASVS, log senza dati personali, hosting UE. |
| **AWS** | Percorso in [ADR-0005](adr/0005-hosting-statico-e-cdn.md). |
| **WebGPU** | Modifica locale al modulo `rendering/` ([ADR-0002](adr/0002-renderer-webgl2-con-percorso-webgpu.md)). |
| **Mondo più esteso** (frazioni, Akrai) | Più zone; se le distanze superano qualche decina di km: origine per zona / *floating origin* ([ADR-0003](adr/0003-sistema-di-coordinate.md)). |
