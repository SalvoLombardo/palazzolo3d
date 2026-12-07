# `src/engine/` — il motore 3D

Rendering, camera, input, caricamento degli asset e gestione del mondo, costruiti su Three.js. **Non sa nulla di Palazzolo**: riceve una descrizione del mondo già validata e la mette in scena.

## Regole

- Importa solo `three` (e `three/addons/...`) e i propri moduli. Mai `app/`, `content/`, `pages/`, `i18n/` o Astro (lo verifica il lint).
- Chi usa il motore lo fa **solo** tramite [`index.ts`](index.ts), la sua API pubblica.
- Nessun testo visibile all'utente: le etichette arrivano già tradotte da `app/`.
- Ogni sottosistema ha un ciclo di vita esplicito (`init` → `update(dt)` → `dispose`) e libera tutte le risorse GPU che crea (vedi [glossario: dispose](../../docs/glossary-3d.md#dispose)).
- Il `WebGLRenderer` si crea solo in `rendering/createRenderer.ts` ([ADR-0002](../../docs/adr/0002-renderer-webgl2-con-percorso-webgpu.md)).

## Sottocartelle

- [`core/`](core/) (M1.1): `Engine`, ciclo di vita dei sottosistemi (`Subsystem`, `SubsystemGroup`), `EventBus` tipizzato, `RenderLoop` con rendering on demand e adattatori del browser (`browser.ts`).
- [`rendering/`](rendering/) (M1.2): creazione del renderer (`createRenderer.ts`, unico punto, ADR-0002), livelli di qualità e pixel ratio, sottosistemi renderer e viewport.
- [`camera/`](camera/) (M1.2, M1.4): camera prospettica con parametri motivati; viste e limiti come dati (`cameraView.ts`); navigazione in orbita con `OrbitControls` (`CameraControlsSubsystem.ts`, ADR-0007); transizioni tra bookmark (`transition.ts`).
- [`world/`](world/): `environment.ts` (luci, cielo a gradiente e nebbia, comuni a tutte le scene, M2.4.1; valori passati dall'app da M5.2, ADR-0021), `zoneStreaming.ts` e `ZoneManager.ts` (streaming delle zone, M2.5, ADR-0012), `terrainLayer.ts` (terreno di una zona in scena, M2.4.1), `groundHeight.ts` (quota del suolo, M2.4.2), `modelLayers.ts` (layer solidi e drappeggiati, M3.6), `monumentLayer.ts` (monumenti delle zone: segnaposto, poi il modello GLB se c'è, M4.3-M4.4, ADR-0019), `testScene.ts` (scena di prova del motore, M1.3).
- [`procedural/`](procedural/): segnaposto procedurali (M4.3, ADR-0018): `solidBuilder.ts` (solidi convessi in una geometria), `churchBaroque.ts`, `placeholder.ts` (un generatore per `kind`).

- [`input/`](input/) (M1.5): azioni della camera indipendenti dal dispositivo (`actions.ts`) e mappatura dei tasti (`keyboard.ts`).
- [`assets/`](assets/) (M1.6): cache dei modelli con reference counting (`AssetManager.ts`), loader glTF con meshopt e KTX2 (`gltf.ts`, ADR-0008), liberazione delle risorse GPU di un sottoalbero (`disposeObject.ts`). `generated/basis-worker.js` è generato da `scripts/build-basis-worker.ts`: non si modifica a mano.
- [`debug/`](debug/) (M1.7): pannello di debug (ADR-0009). `frameStats.ts` calcola FPS e righe da mostrare (logica pura, testata in Node); `DebugPanel.ts` costruisce il DOM; `loadDebugPanel.ts` è l'unico punto esportato e lo carica con un import dinamico, così resta fuori dal motore scaricato da tutti.

- [`picking/`](picking/) (M4.5.1, ADR-0020): `PickingSubsystem.ts` distingue un tocco da un trascinamento e passa il punto toccato all'`Engine`, che lancia il raggio.
- [`poi/`](poi/) (M4.5.1, ADR-0020): `PoiMarkers.ts` (marcatori sprite dei punti di interesse, selezione, intersezione col raggio) e `poiLayer.ts` (POI di una zona in scena).

- [`geo/`](geo/) (M2.1): conversioni UTM 33N ↔ scena e azimut → rotazione (ADR-0003), funzioni pure verificate con i vettori condivisi con la pipeline Python (`tests/fixtures/geo-vectors.json`).

Responsabilità di ciascuna: [architettura §5.1](../../docs/architecture.md#51-moduli-e-responsabilità).
