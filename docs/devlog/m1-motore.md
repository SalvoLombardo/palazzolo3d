# M1 — Motore di base (in corso)

## In sintesi

Il motore 3D prende forma: prima il nucleo che orchestra i sottosistemi, poi renderer, scena di prova, camera, input e caricamento degli asset. Da M1.3 c'è anche qualcosa da vedere: la scena di prova nella pagina Esplora.

## Cosa è stato fatto

### 2026-12-04 — M1.1 Nucleo del motore

- **`Subsystem` e `SubsystemGroup`**: ogni parte del motore ha lo stesso ciclo di vita (`init` → `update(dt)` → `dispose`). L'inizializzazione segue l'ordine di registrazione e la distruzione l'ordine inverso, come i context manager annidati in Python. Se un `init` fallisce, o l'utente lascia la pagina durante il caricamento, tutto ciò che era già stato allocato viene liberato: sulla GPU non restano risorse orfane.
- **`EventBus` tipizzato**: publish/subscribe in-process. Il compilatore verifica nomi degli eventi e payload; ogni iscrizione restituisce la funzione per annullarla, e un test verifica che dopo il `dispose` non resti alcun listener.
- **`RenderLoop` con rendering on demand**: si ridisegna solo se un sottosistema sta animando o se qualcuno ha chiamato `invalidate()`. Con la scena ferma la GPU riposa, e su un telefono questo conta molto per la batteria. Si ferma anche a pagina nascosta, e il `dt` è limitato per evitare salti dopo una pausa.
- **`Engine`**: unisce i tre pezzi ed è l'unica classe esportata, insieme ai tipi, dall'API pubblica del motore.
- Le API del browser (`requestAnimationFrame`, `document.visibilityState`) sono iniettate come interfacce: 33 test unitari fanno avanzare il tempo frame per frame senza browser. Copertura di `engine/core` oltre il 95% delle righe.

### 2026-12-04 — M1.2 Renderer e ridimensionamento

- **`createRenderer`** è l'unico punto in cui nasce il `WebGLRenderer` (ADR-0002). Uscita in sRGB e tone mapping **Neutral**, scelto perché altera il meno possibile il colore dei materiali.
- **Livelli di qualità** (`low` / `medium` / `high`): limitano il pixel ratio a 1 / 1,5 / 2 e attivano l'antialiasing solo dal livello medio. Un telefono con DPR 3 al livello medio disegna 4 volte meno pixel che a piena densità.
- **Ridimensionamento**: un `ResizeObserver` sul canvas aggiorna i pixel interni del renderer (non lo stile: niente stili inline, come vuole la CSP) e l'aspetto della camera, poi chiede un frame. Dimensioni nulle (canvas nascosto) e ripetizioni vengono ignorate.
- **Camera** con FOV 50°, near 0,5 m e far 4000 m, ognuno motivato nel codice: il rapporto far/near moderato protegge la precisione del depth buffer.
- L'`Engine` ora parte da un canvas: `new Engine({ canvas })`. Le dipendenze dal browser (frame, visibilità, dimensioni, DPR, creazione del renderer) sono raccolte in `EnginePlatform`, così i test le sostituiscono e verificano tutto in Node, senza GPU (148 test).
- Il test e2e del ridimensionamento nel browser vero arriva con la pagina Esplora (M1.3), la prima che usa il motore.

### 2026-12-04 — M1.3 Scena di prova e pagina "Esplora"

- **Pagine `/it/esplora/` e `/en/explore/`**, con slug tradotti presi da un'unica tabella (`src/i18n/routes.ts`): il compilatore pretende un percorso per ogni lingua. La home ha un link all'anteprima.
- **Il motore si scarica solo lì**: il JavaScript iniziale della pagina è un "guscio" di 1,5 KiB che controlla WebGL2 e poi scarica il viewer con un import dinamico (motore + Three.js: 130 KiB compressi, budget 250). La home non scarica JavaScript. Lo script dei budget ora fallisce se Three.js compare nel JavaScript iniziale di una pagina qualunque.
- **Sessione della vista** (`src/app/explore/session.ts`): se l'utente lascia la pagina mentre il motore si scarica o si avvia, il viewer arrivato in ritardo viene liberato e la pagina non dice "pronto". Su `pagehide` il motore viene liberato e su `pageshow` da bfcache ricreato. Senza WebGL2 compare un messaggio con il link alla home e il motore non viene scaricato.
- **Scena di prova** (`src/engine/world/testScene.ts`): piano, luce emisferica, sole, un blocco, una colonna, una cupola e un cono rosso **a nord** (−Z, ADR-0003), utile per accorgersi a colpo d'occhio di un errore di orientamento. È un sottosistema come gli altri: aggiunge il suo sottoalbero e alla chiusura libera geometrie e materiali.
- **Engine**: i sottosistemi aggiuntivi diventano *factory* che ricevono scena, camera e `invalidate()`; nuovo evento `rendered`; opzione `deterministic` (tempo congelato, DPR 1) per i test.
- **Modalità test `?test`**: scena deterministica e una sonda di sola lettura (`window.__palazzolo3dTest`), in un chunk separato che i visitatori non scaricano mai. Gli e2e la usano per verificare che, al cambio di viewport, canvas e aspetto della camera si aggiornino (il test spostato da M1.2).
- **Primo test visivo della scena** (WebGL via SwiftShader nel container Docker). La tolleranza è stata tarata a **zero pixel diversi**: 12 esecuzioni ripetute sono identiche, mentre la vecchia tolleranza dello 0,1% lasciava passare sia una riga di testo nuova nella home sia lo spostamento di 1 m del cono (341 pixel diversi). Il test che lo dimostrava è stato fatto a mano, spostando il cono e verificando che il test fallisse.

![Scena di prova di M1.3 (immagine di riferimento del test visivo)](img/m1/test-scene.png)

**Imparato**: TypeScript considera ancora valido un controllo su `this.closed` fatto *prima* di un `await`, ma nel frattempo `close()` può essere stato chiamato: in `session.ts` lo stato si rilegge con un metodo dopo ogni attesa. E una tolleranza "piccola" in percentuale non è piccola su un'immagine grande: va scelta guardando cosa lascia passare, non a sentimento.

### 2026-12-04 — M1.4 Camera e controlli

- **[ADR-0007](../adr/0007-controlli-della-camera.md)**: `OrbitControls` di Three.js invece di `camera-controls`. Non aggiunge dipendenze, segue la versione di Three.js e dalla r187 ha un'API programmatica sufficiente per la tastiera di M1.5. Transizioni e limiti li scriviamo noi, come funzioni pure testate.
- **Navigazione in orbita** (`src/engine/camera/CameraControlsSubsystem.ts`):
  - gesti: un dito o il tasto sinistro ruotano, due dita o il tasto destro spostano parallelamente al suolo, pizzico o rotella avvicinano;
  - limiti: distanza da 8 a 140 m, inclinazione al massimo 85° dalla verticale (la camera non va mai sotto il suolo), bersaglio entro 45 m dal centro;
  - con l'inerzia la camera scivola dopo il rilascio e poi il loop si ferma: il rendering on demand resta valido.
- **Bookmark e transizioni** (`transition.ts`):
  - ease-in-out cubico su posizione e punto guardato, con durata da 0,6 a 2 s secondo la distanza;
  - con `prefers-reduced-motion` il salto è un taglio netto;
  - un gesto dell'utente interrompe la transizione.
  - Due pulsanti HTML ("Vista d'insieme", "Verso il nord") comandano le inquadrature.
- **Test**:
  - in Node, con un finto elemento DOM su cui `OrbitControls` registra i listener: si simula un trascinamento vero e si verifica che il `dispose` rimuova tutti i listener;
  - e2e con mouse su desktop e con touch a uno e due dita sul telefono emulato (eventi touch via protocollo DevTools);
  - nuova immagine di riferimento per il bookmark "nord".
- **Imparato**: l'opzione `style` di `toHaveScreenshot` inietta un `<style>`, che la nostra CSP blocca (giustamente). Il primo tentativo di nascondere i pulsanti negli screenshot è fallito in silenzio e l'ha scoperto il test ripetuto 3 volte. Ora il test imposta `element.style` (CSSOM), che la CSP consente.
- **Da verificare a mano su un telefono reale** (criterio di M1.4.2, non automatizzabile): fluidità dei gesti, sensibilità di rotazione e pizzico, `touch-action` sul canvas (la pagina deve restare scorrevole fuori dalla scena). Per provarlo prima del deploy: `npm run build && node scripts/serve-dist.ts --host 0.0.0.0 --port 4329` e aprire `http://<IP-del-Mac>:4329/it/esplora/` dal telefono sulla stessa rete Wi-Fi.

![Bookmark "nord" della scena di prova (immagine di riferimento del test visivo)](img/m1/test-scene-north.png)

### 2026-12-04 — M1.5 Input e tastiera

- **Azioni della camera** (`src/engine/input/`):
  - tastiera e interfaccia si traducono in tre azioni, `orbit`, `pan` e `zoom`, eseguite da `Engine.perform()` con gli stessi limiti e la stessa inerzia dei gesti;
  - la mappatura dei tasti è una funzione pura: frecce ruotano, Maiusc + frecce o W A S D spostano, `+`/`−` zoom;
  - con Ctrl, Alt o Cmd non si intercetta nulla: sono scorciatoie del browser.
- **Scena focalizzabile**: il contenitore del canvas entra nell'ordine di tabulazione solo a scena pronta (`role="group"`, nome descrittivo, istruzioni collegate). Le scorciatoie valgono solo lì (WCAG 2.1.4), quindi altrove le frecce scorrono la pagina come sempre.
- **Finestra di aiuto**:
  - `<dialog>` nativo aperto come modale, con il pulsante "Comandi" o con `?` sulla scena;
  - il resto della pagina diventa inerte e `Esc` chiude, senza codice nostro;
  - il focus torna da dove si era partiti.
- **Trovati dai test**:
  - **trappola di `OrbitControls`**: `dollyIn(s)` *moltiplica* la distanza per `s` (la rotella gli passa valori < 1), quindi `dollyIn(1.2)` allontanava la camera. L'ha scoperto il test unitario dello zoom.
  - **controprova sul `preventDefault`**: togliendolo, il test sullo scroll restava verde, perché in questo layout Chrome non scorre comunque. Ora il test legge direttamente `event.defaultPrevented`, e la controprova fallisce come deve.

### 2026-12-04 — M1.6 AssetManager

- **Modello di prova**:
  - `public/models/test-pillar.glb`, un pilastro di 3 × 5 × 3 m in conci di calcare, 13 KB, compresso come lo saranno i modelli veri: geometria meshopt, texture KTX2 ETC1S con mipmap;
  - texture e geometria sono procedurali (`scripts/lib/test-model.ts`), quindi nostre e senza problemi di licenza;
  - l'encoder KTX2 (KTX-Software di Khronos) gira in Docker con versione e SHA-256 fissati: sul Mac non si installa nulla;
  - l'output è deterministico: due generazioni danno lo stesso hash.
- **`AssetManager`** (`src/engine/assets/`):
  - cache per URL con *reference counting*: due richieste dello stesso modello sono un solo download;
  - ogni utilizzatore riceve un handle e lo restituisce; all'ultimo `release()` geometrie, materiali e texture si liberano subito;
  - la chiusura libera anche ciò che è ancora in caricamento;
  - in scena vanno solo copie del modello, che condividono la memoria GPU con l'originale in cache.
- **Il problema della CSP** ([ADR-0008](../adr/0008-caricamento-degli-asset.md)):
  - la roadmap prevedeva di aggiungere `'wasm-unsafe-eval'` e `worker-src blob:`, ma non bastava;
  - il decoder Basis distribuito con Three.js genera funzioni con `new Function(…)` dentro il suo worker, e un worker `blob:` eredita la CSP della pagina;
  - invece di aprire `'unsafe-eval'` a tutto il sito, il worker è servito come file nostro (`/_astro/basis-worker.<hash>.js`) con una CSP propria: eval ammesso solo lì, `default-src 'none'`, quindi niente rete;
  - il file non è scritto a mano: è ciò che `KTX2Loader` metterebbe nel blob, catturato eseguendolo in Node, e un test segnala quando va rigenerato;
  - la pagina resta senza `'unsafe-eval'` e senza `blob:`.
- **Verifiche**:
  - meccanismo controllato su Chromium e WebKit (nuovo progetto `e2e-webkit` in CI: è il motore di tutti i browser su iPhone) e a mano su Firefox 159;
  - test di memoria: 10 cicli carica/scarica riportano i contatori della GPU ai valori iniziali; togliendo `texture.dispose()` fallisce (controprova).
- **Trovati strada facendo**:
  - **la seconda texture**: la scena "senza texture" ne ha già una, la piccola tabella DFG che Three.js r187 usa per i materiali PBR; per questo il conteggio atteso è 2;
  - **una pulizia mancante** in `SubsystemGroup`: se l'avvio di un sottosistema falliva *dopo* la chiusura (caso tipico: caricamento interrotto perché si lascia la pagina), quel sottosistema non veniva distrutto. Ora sì, con un test.
- **Peso**: il chunk del motore passa da 136 a 190 KiB compressi (budget 250), per loader glTF, KTX2 e decoder meshopt. Il `.wasm` di Basis (239 KiB compressi) si scarica solo nella pagina Esplora.

![Scena di prova con il pilastro KTX2 (immagine di riferimento del test visivo)](img/m1/test-scene-pillar.png)

### 2026-12-04 — M1.7 Debug

- **Pannello `?debug`** (`src/engine/debug/`): FPS, durata dell'ultimo frame, draw call e triangoli, geometrie e texture in memoria GPU, modelli in cache, posizione della camera e punto guardato. Si aggiorna due volte al secondo.
- **Niente lil-gui** ([ADR-0009](../adr/0009-pannello-di-debug.md)): la roadmap lo indicava, ma inietta il suo CSS con un `<style>` (bloccato dalla nostra CSP) e scrive etichette con `innerHTML`, cosa che impedirebbe di attivare Trusted Types. Per una decina di valori in sola lettura bastano un centinaio di righe con `createElement` e `textContent`.
- **FPS a 0 non è un errore**: con il rendering on demand, a scena ferma non si disegna nulla. L'opzione "Continuous rendering" chiede un frame dopo l'altro e mostra quanti ne regge il dispositivo: è il numero da usare per il protocollo di misura di [performance.md](../performance.md#protocollo-di-misura-su-dispositivo).
- **Fuori dal bundle principale**:
  - il pannello arriva con un import dinamico solo con `?debug` (1,1 KiB compressi);
  - trovato in build: un normale `import` del CSS veniva portato da Astro nell'HTML di Esplora, per tutti. Ora il CSS è importato come URL e collegato con un `<link>` all'apertura;
  - lo script di budget ha una regola nuova: il testo "Continuous rendering" deve comparire solo in `_astro/DebugPanel.*`, e la regola fallisce se non compare affatto.
- **Posizione**: in basso a sinistra, perché in alto i pulsanti delle inquadrature devono restare cliccabili.

### 2026-12-05 — M1.8 Caricamento e fallback

- **Progresso per passi, non per byte**: il browser non dà la percentuale di un `import()` dinamico, quindi la barra mostra le due attese reali che la sessione osserva: il download del motore (con Three.js, il grosso dei byte) e l'avvio della scena con il caricamento dei modelli. Una barra percentuale avrebbe finto una precisione che non c'è.
- **Annunci**:
  - una regione `role="status"`, presente vuota fin dall'inizio, riceve lo stesso testo che si vede: passo 1, passo 2, "La scena 3D è pronta.", oppure il messaggio di errore;
  - presente fin dall'inizio perché molti lettori di schermo annunciano solo i cambiamenti di una regione che esiste già;
  - i testi stanno nell'HTML tradotto in build: lo script li copia con `textContent`.
- **Nessun vicolo cieco**:
  - sotto la scena c'è una "Versione testuale", con un link in cima alla pagina per chi la preferisce anche quando il 3D funziona;
  - senza WebGL2, dopo un errore o senza JavaScript, il messaggio porta lì; il riquadro della scena si riduce al messaggio e le istruzioni per muoversi spariscono;
  - l'elenco dei luoghi arriverà con i dati (M4.2) e le pagine non-3D (M6.3): oggi la versione testuale descrive la scena di prova e rimanda alla home.
- **Test**: le richieste del motore e del modello vengono trattenute dal test (`page.route`), così il caricamento si ferma esattamente al passo da verificare, su qualunque macchina. Scoperto strada facendo: `getByText` di Playwright ignora il contenuto di `<noscript>`.
- **Dettaglio trovato dal test visivo**: Astro toglie lo spazio tra un testo e un a capo seguito da un tag ("·Torna alla home"); ora gli spazi sono espliciti.

![Schermata di caricamento (immagine di riferimento del test visivo)](img/m1/explore-loading.png)

![Pagina Esplora senza WebGL2 (immagine di riferimento del test visivo)](img/m1/explore-unsupported.png)

### 2026-12-05 — Chiusura di M1 (`v0.2.0`)

- **Risultato**: una scena di prova navigabile da mouse, touch e tastiera, con un modello compresso (meshopt + KTX2) caricato sotto una CSP rigorosa, rendering on demand, pannello di debug, caricamento accessibile e versione testuale. Tutto verificato in CI su Chromium e WebKit, con regressione visiva a zero pixel di tolleranza.
- **Numeri**: JavaScript iniziale di Esplora 1,8 KiB; motore 190,5 KiB compressi (budget 250); 313 test unitari, 89 e2e, 7 test visivi.
- **Tag**: `v0.2.0` sul merge di chiusura. Contestualmente `v0.1.0` è stato apposto a posteriori sull'ultimo merge di M0: M0.5 (anteprime su Cloudflare) resta rimandato in attesa dell'account.
- **Resta da fare a mano**: verifica dei gesti su un telefono vero (M1.4.2, istruzioni sopra). *Aggiornamento 2026-12-07*: fatta dal proprietario su un telefono reale, sulla build di fine M4 (gesti, punti di interesse, percorso di visita): tutto funziona. L'immagine qui sotto è l'emulazione di un Pixel 7 in Chromium.

![Pagina Esplora su telefono (emulazione Pixel 7)](img/m1/explore-phone.png)

## Concetti 3D introdotti

- [Render loop](../glossary-3d.md#render-loop): `requestAnimationFrame`, `dt`, rendering on demand.
- [Dispose](../glossary-3d.md#dispose): perché la memoria GPU va liberata a mano e in quale ordine.
- [Scene graph](../glossary-3d.md#scene-graph), [trasformazioni](../glossary-3d.md#trasformazioni), [mesh, geometria, materiale](../glossary-3d.md#mesh-geometria-materiale), [luci](../glossary-3d.md#luci), [materiali PBR](../glossary-3d.md#materiali-pbr): la scena di prova (M1.3).
- [Coordinate sferiche](../glossary-3d.md#coordinate-sferiche), [interpolazione ed easing](../glossary-3d.md#interpolazione-ed-easing): navigazione in orbita e transizioni (M1.4).
- [glTF e GLB](../glossary-3d.md#gltf-e-glb), [compressione meshopt e KTX2](../glossary-3d.md#compressione-meshopt-e-ktx2), [texture e mipmap](../glossary-3d.md#texture-e-mipmap), [UV mapping](../glossary-3d.md#uv-mapping), [normali](../glossary-3d.md#normali), [vertici, triangoli e indici](../glossary-3d.md#vertici-triangoli-e-indici): il modello di prova e il suo caricamento (M1.6).
- [Renderer](../glossary-3d.md#renderer), [spazio colore e tone mapping](../glossary-3d.md#spazio-colore-e-tone-mapping), [device pixel ratio](../glossary-3d.md#device-pixel-ratio), [camera](../glossary-3d.md#camera), [depth buffer](../glossary-3d.md#depth-buffer-e-z-fighting).

## Prossimi passi

M2: il terreno di Palazzolo dai dati altimetrici (TINITALY), con il sistema di coordinate condiviso tra pipeline Python e motore.
