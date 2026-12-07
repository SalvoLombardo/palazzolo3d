# Architecture Decision Records (ADR)

Un ADR registra **una** decisione architetturale: il contesto, le opzioni considerate, la scelta e le conseguenze. Serve a chi arriverà dopo (anche a noi tra sei mesi) per capire *perché* il progetto è fatto così, senza dover ricostruire ragionamenti dalle commit.

## Regole

- Un file per decisione, numerato in sequenza: `NNNN-titolo-in-kebab-case.md`.
- Gli ADR non si riscrivono: se una decisione cambia si crea un nuovo ADR che **sostituisce** il precedente, e il vecchio viene marcato `Sostituito da ADR-XXXX`.
- Stati possibili: `Proposto` → `Accettato` | `Rifiutato`; in seguito `Deprecato` o `Sostituito da ADR-XXXX`.
- Le decisioni bloccanti o difficili da invertire (framework, servizi a pagamento, licenze) restano `Proposto` finché il proprietario del progetto non le approva.
- Nuovo ADR: copia [`template.md`](template.md).

## Indice

| # | Titolo | Stato |
|---|---|---|
| [0001](0001-stack-tecnologico.md) | Stack tecnologico: Three.js + TypeScript, guscio statico Astro, Python per i dati | Accettato |
| [0002](0002-renderer-webgl2-con-percorso-webgpu.md) | Renderer WebGL2 nel prototipo, percorso verso WebGPU | Accettato |
| [0003](0003-sistema-di-coordinate.md) | Sistema di coordinate: UTM 33N → scena locale in metri, Y-up | Accettato |
| [0004](0004-contenuti-data-driven-validati-da-schema.md) | Contenuti guidati da dati, validati con schema Zod esportato in JSON Schema | Accettato |
| [0005](0005-hosting-statico-e-cdn.md) | Hosting statico su Cloudflare, build agnostica, percorso verso AWS | Accettato |
| [0006](0006-strumenti-di-test.md) | Strumenti di test: Vitest, Playwright (e2e, visivo, axe), pytest, Lighthouse CI | Accettato |
| [0007](0007-controlli-della-camera.md) | Controlli della camera: OrbitControls di Three.js e transizioni proprie | Accettato |
| [0008](0008-caricamento-degli-asset.md) | Caricamento degli asset: GLTFLoader con meshopt e KTX2, cache con reference counting, worker del decoder come file proprio | Accettato |
| [0009](0009-pannello-di-debug.md) | Pannello di debug proprio invece di lil-gui | Accettato |
| [0010](0010-mesh-del-terreno.md) | Mesh del terreno: TIN propria su Delaunay di scipy, con tutti i nodi di bordo | Accettato |
| [0011](0011-output-della-pipeline.md) | Output della pipeline: GLB scritti in proprio e manifest del mondo come contratto | Accettato |
| [0012](0012-streaming-delle-zone.md) | Streaming delle zone: distanza dalla camera alla scatola della zona, con isteresi | Accettato |
| [0013](0013-estrusione-degli-edifici.md) | Edifici LoD1: estrusione con fondazione e una mesh per zona con l'indice dell'edificio per vertice | Accettato |
| [0014](0014-compressione-dei-glb-del-mondo.md) | GLB del mondo: quantizzazione in Python, compressione meshopt senza perdita con Node | Accettato |
| [0015](0015-strade-drappeggiate.md) | Strade: nastri per genere senza sovrapposizioni, ritagliati sui triangoli del terreno | Accettato |
| [0016](0016-layer-delle-zone-nel-motore.md) | Layer delle zone nel motore: tipi di trattamento, caricamento in parallelo, polygon offset sulle superfici drappeggiate | Accettato |
| [0017](0017-modello-dei-contenuti-dei-luoghi.md) | Modello dei contenuti dei luoghi e controllo `content:check` | Accettato |
| [0018](0018-segnaposto-procedurali-dei-monumenti.md) | Segnaposto procedurali dei monumenti: generati nel motore, facciata verso +Z, fondazione sul terreno, edificio OSM escluso in pipeline | Accettato |
| [0019](0019-sostituzione-dei-segnaposto-con-modelli-glb.md) | Sostituzione con modelli GLB: manifest come modulo virtuale, scambio dopo il caricamento, `assets:build` con gltfpack, glTF-Validator e KTX2, regole Blender testabili | Accettato |
| [0020](0020-punti-di-interesse-e-percorso-di-visita.md) | Punti di interesse e percorso di visita: marcatori sprite, tocco distinto dal trascinamento, meccanismo nel motore e politica nell'app, elenco generato in build | Accettato |
| [0021](0021-luce-cielo-e-nebbia.md) | Luce, cielo e nebbia: sole del mattino d'estate per azimut ed elevazione, valori nell'app, cielo come texture equirettangolare, nebbia lineare del colore dell'orizzonte | Accettato |
