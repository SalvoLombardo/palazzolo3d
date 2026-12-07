# ADR-0008: Caricamento degli asset: GLTFLoader con meshopt e KTX2, cache con reference counting, worker del decoder come file proprio

- **Stato:** Accettato (2026-12-04)
- **Data:** 2026-12-04
- **Decisori:** sviluppo (decisione non bloccante secondo le regole del progetto: nessun servizio, licenze compatibili, reversibile dietro il modulo `assets/`)
- **Collegati:** [asset-pipeline](../asset-pipeline.md), [sicurezza §2](../security.md#2-header-http), [prestazioni](../performance.md), [testing](../testing.md), [roadmap M1.6](../roadmap.md), [ADR-0002](0002-renderer-webgl2-con-percorso-webgpu.md)

## Contesto

Da M1.6 il motore carica modelli **GLB** prodotti dalla nostra pipeline (docs/asset-pipeline.md), compressi:

- geometrie con **meshopt** (`EXT_meshopt_compression`, normali quantizzate con `KHR_mesh_quantization`);
- texture **KTX2 / Basis Universal** (`KHR_texture_basisu`), che restano compresse anche nella memoria della GPU.

Servono quindi:

1. un loader che capisca queste estensioni, con **decoder WebAssembly serviti dal nostro dominio** (niente CDN di terzi: privacy e CSP);
2. una **cache**: lo stesso modello usato in più punti si scarica una volta sola e occupa la GPU una volta sola; si libera quando nessuno lo usa più (`dispose`), in modo deterministico, anche se la pagina si chiude a caricamento in corso;
3. una **CSP** che resti restrittiva.

Il terzo punto ha richiesto un'indagine. Il decoder Basis distribuito con Three.js (`basis_transcoder.js`) è compilato con Emscripten/embind, che a runtime genera funzioni con `new Function(…)`: un *eval* di JavaScript. `KTX2Loader` lo esegue in un Web Worker creato da un URL `blob:`, e **un worker `blob:` eredita la CSP della pagina**. Con la sola aggiunta di `'wasm-unsafe-eval'` e `worker-src blob:` il decoder fallisce (verificato: "Evaluating a string as JavaScript violates the following Content Security Policy directive").

Infine serve un **modello di prova** compresso esattamente come lo saranno quelli veri, con licenza nostra.

## Opzioni considerate

### Loader e cache

1. **`GLTFLoader` + `MeshoptDecoder` + `KTX2Loader` di Three.js** (MIT, già nel pacchetto `three`), con una cache nostra a conteggio dei riferimenti e loader iniettato.
   - Pro: nessuna dipendenza nuova a runtime; stessi aggiornamenti di Three.js; la cache, piccola, si testa in Node con un loader finto.
   - Contro: la cache va scritta (circa 150 righe con i commenti).
2. **Cache di Three.js (`THREE.Cache`)**: mette in cache solo i *file* scaricati, non gli oggetti in memoria GPU, e non sa quando liberarli. Non risolve il problema.
3. **Librerie di gestione degli asset di terzi**: dipendenza in più per una logica di poche righe.

### Il decoder Basis sotto CSP

1. **`'unsafe-eval'` nella CSP della pagina.** Semplice, ma riapre `eval()` per tutto il sito: è la protezione più importante contro l'iniezione di codice. Rifiutata.
2. **Ricompilare il transcoder Basis senza esecuzione dinamica** (Emscripten `-sDYNAMIC_EXECUTION=0`) in Docker. Nessun eval da nessuna parte, ma ci renderebbe responsabili della compilazione e dell'aggiornamento di un modulo WebAssembly di terzi, allineato a mano al protocollo di `KTX2Loader`. Costo di manutenzione alto.
3. **Worker servito come file del nostro dominio, con una CSP propria.** Un worker caricato da URL (non `blob:`) riceve la CSP dalla propria risposta HTTP. Si concede `'unsafe-eval'` **solo** a quel file, con `default-src 'none'`: niente rete, niente altri script, niente DOM (i worker non lo hanno). La pagina mantiene `script-src 'self' 'wasm-unsafe-eval'` e `worker-src 'self'`, senza `blob:`.
   - Il contenuto del file è esattamente quello che `KTX2Loader` metterebbe nel blob: non si scrive a mano, si cattura eseguendo `KTX2Loader.init()` in Node (`scripts/lib/basis-worker.ts`). Un test fallisce se Three.js cambia e il file va rigenerato.
   - Del `KTX2Loader` si cambia solo l'indirizzo da cui crea i worker (`workerSourceURL`); protocollo dei messaggi, formati e pool restano quelli di Three.js.
   - Contro: dipende da un dettaglio interno di `KTX2Loader` (protetto dall'e2e); `basis_transcoder.js` viene scaricato due volte (una dal loader per comporre il blob che non usiamo, una dentro il worker): circa 15 KiB compressi in più, una volta sola grazie alla cache immutabile.

### Strumenti per il modello di prova

1. **KTX-Software (Khronos, Apache-2.0) in Docker**, con immagine base fissata per digest e pacchetto verificato con SHA-256; **glTF Transform** (`@gltf-transform/core`, `@gltf-transform/extensions`, MIT) e **meshoptimizer** (MIT) come dipendenze di sviluppo per comporre il GLB. `@gltf-transform/functions` è escluso: porta con sé `sharp`, un pacchetto nativo che richiede script di installazione (disattivati da `.npmrc`).
2. **Installare KTX-Software sul Mac** (pacchetto `.pkg`): passo manuale, non riproducibile in CI.
3. **Encoder KTX2 non ufficiali da npm**: meno diffusi e verificati.

## Decisione

- **Loader**: `GLTFLoader` con `MeshoptDecoder` e `KTX2Loader` di Three.js (`src/engine/assets/gltf.ts`), creato al primo caricamento perché `KTX2Loader.detectSupport` ha bisogno del renderer.
- **Cache**: `AssetManager` (`src/engine/assets/AssetManager.ts`) con handle e `release()`; l'Engine la possiede, la offre ai sottosistemi tramite `EngineContext.assets` e la svuota **prima** di distruggere i sottosistemi, mentre il renderer è ancora vivo. In scena vanno solo **copie** del modello (`instantiateModel`), che condividono geometrie e texture con l'originale in cache.
- **Decoder**: opzione 3, worker come file proprio con CSP confinata. Il file `.wasm` e il worker sono serviti con l'hash nel nome da `/_astro/` (cache immutabile); il decoder meshopt è WebAssembly incluso nel nostro JavaScript.
- **Modello di prova**: `public/models/test-pillar.glb` (13 KB), generato in modo deterministico da `scripts/build-test-model.ts` con KTX-Software in Docker e glTF Transform; versionato, così la CI non ha bisogno di Docker per i test.

## Conseguenze

- Positive:
  - la CSP della pagina resta senza `'unsafe-eval'` e senza `blob:`; l'eval esiste solo in un worker senza rete;
  - il meccanismo è verificato in automatico su **Chromium e WebKit** (il motore di tutti i browser su iPhone e iPad, progetto `e2e-webkit` in CI) e a mano su **Firefox 159** (2026-12-04);
  - il test di memoria (10 cicli carica/scarica) dimostra che geometrie e texture tornano al valore iniziale; con una texture non liberata fallisce (controprova eseguita);
  - la stessa catena (KTX-Software in Docker, glTF Transform) è la base di `assets:build` (M4.4.3), con gltfpack e glTF-Validator: [ADR-0019](0019-sostituzione-dei-segnaposto-con-modelli-glb.md).
- Negative / costi accettati:
  - il chunk del motore cresce di circa 54 KiB compressi (loader glTF, KTX2, decoder meshopt): 190 KiB su 250 di budget;
  - circa 15 KiB compressi di `basis_transcoder.js` scaricati e non usati (vedi sopra);
  - il worker generato (69 KB) va rigenerato a ogni aggiornamento di Three.js che tocca `KTX2Loader`: lo segnala il test, si esegue `node scripts/build-basis-worker.ts`;
  - il pattern `_headers` `/_astro/basis-worker.*` e il distacco `! Content-Security-Policy` vanno verificati sull'hosting reale al primo deploy di anteprima (M0.5): il server di test li applica come documentato da Cloudflare.
- Cosa ci farebbe rivedere la decisione:
  - un transcoder Basis distribuito senza esecuzione dinamica (via l'eccezione nella CSP del worker);
  - un cambiamento di `KTX2Loader` che renda impossibile scegliere l'URL del worker (si passerebbe all'opzione 2);
  - il passaggio a WebGPU (ADR-0002), che usa gli stessi loader con un renderer diverso.
