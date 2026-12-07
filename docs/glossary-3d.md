# Glossario di grafica 3D (per sviluppatori backend)

> Ogni voce spiega il concetto con analogie dal mondo backend quando aiutano, dice **perché conta in questo progetto** e indica **dove compare** nel codice. I percorsi dei file sono quelli previsti dall'[architettura](architecture.md#3-struttura-del-repository): la colonna verrà aggiornata man mano che il codice viene scritto.
>
> Voci in ordine di "percorso di studio": dalle basi (cos'è una scena) alle ottimizzazioni.

## Indice

- Basi: [GPU, WebGL e WebGPU](#gpu-webgl-e-webgpu) · [Renderer](#renderer) · [Scene graph](#scene-graph) · [Trasformazioni](#trasformazioni) · [Sistema di coordinate](#sistema-di-coordinate) · [Render loop](#render-loop)
- Oggetti: [Mesh, geometria, materiale](#mesh-geometria-materiale) · [Vertici, triangoli e indici](#vertici-triangoli-e-indici) · [Normali](#normali) · [Solido chiuso](#solido-chiuso) · [Generazione procedurale](#generazione-procedurale) · [Fondazione](#fondazione) · [UV mapping](#uv-mapping) · [Texture e mipmap](#texture-e-mipmap) · [Shader](#shader)
- Luce e colore: [Luci](#luci) · [Cielo e nebbia](#cielo-e-nebbia) · [Materiali PBR](#materiali-pbr) · [Ombre e shadow map](#ombre-e-shadow-map) · [Spazio colore e tone mapping](#spazio-colore-e-tone-mapping)
- Vista: [Camera](#camera) · [Coordinate sferiche](#coordinate-sferiche) · [Interpolazione ed easing](#interpolazione-ed-easing) · [Frustum e frustum culling](#frustum-e-frustum-culling) · [Quota del suolo](#quota-del-suolo) · [Depth buffer e z-fighting](#depth-buffer-e-z-fighting) · [Device pixel ratio](#device-pixel-ratio) · [Raycasting](#raycasting) · [Sprite e billboard](#sprite-e-billboard)
- Asset: [glTF e GLB](#gltf-e-glb) · [Compressione: meshopt e KTX2](#compressione-meshopt-e-ktx2) · [Quantizzazione](#quantizzazione)
- Prestazioni: [Draw call](#draw-call) · [Instancing](#instancing) · [Merge e BatchedMesh](#merge-e-batchedmesh) · [LOD](#lod) · [Streaming delle zone](#streaming-delle-zone) · [Dispose](#dispose) · [Precisione float32](#precisione-float32)
- Dati geografici: [DEM, DTM, DSM](#dem-dtm-dsm) · [TIN](#tin) · [Gonne (skirts)](#gonne-skirts) · [LoD1 ed estrusione](#lod1-ed-estrusione) · [Proiezione UTM](#proiezione-utm)

---

## Basi

### GPU, WebGL e WebGPU

La **GPU** è un processore specializzato nel fare la stessa operazione su milioni di dati in parallelo (vertici, pixel). Il browser vi accede tramite un'API: **WebGL2** (basata su OpenGL ES 3.0, universale) o **WebGPU** (più moderna, più vicina alle API native Vulkan/Metal/D3D12). Analogia: la GPU è un database colonnare molto veloce ma con un protocollo di comunicazione costoso; WebGL/WebGPU sono i driver.
**Nel progetto**: usiamo WebGL2 tramite Three.js ([ADR-0002](adr/0002-renderer-webgl2-con-percorso-webgpu.md)).
**Dove**: `src/engine/rendering/createRenderer.ts`, `src/app/explore/webgl.ts` (controllo del supporto WebGL2 prima di scaricare il motore).

### Renderer

L'oggetto che prende la scena e la camera e produce un'immagine nel `<canvas>`, traducendo tutto in comandi per la GPU. In Three.js: `WebGLRenderer`. Gestisce anche dimensioni del canvas, color management, ombre. Possiede un **contesto WebGL**, una risorsa limitata (il browser ne concede pochi per pagina): va liberato con `dispose()` quando la vista si chiude.
**Dove**: `src/engine/rendering/createRenderer.ts` (unico punto di creazione), `src/engine/rendering/RendererSubsystem.ts` (ciclo di vita, dimensioni).

### Scene graph

La scena è un **albero** di oggetti (`Object3D`): ogni nodo ha una posizione/rotazione/scala **relativa al genitore**. Muovendo il genitore si muovono tutti i figli. Analogia: un filesystem dove spostare una cartella sposta tutto il contenuto, o il DOM. Esempio: il nodo "Chiesa di San Sebastiano" ha figli "facciata", "campanile"; ruotando la chiesa per orientarla verso la piazza ruotano anche i figli.
**Nel progetto**: ogni zona è un sottoalbero, ogni layer un nodo figlio: scaricare una zona = staccare il sottoalbero e liberarne le risorse.
**Dove**: `src/engine/core/Engine.ts` (la radice `scene`), `src/engine/world/testScene.ts` (un `Group` che raccoglie la scena di prova in un sottoalbero), `src/engine/world/ZoneManager.ts` (un nodo `zone-<id>` per zona, con un figlio per layer: terreno, strade, edifici, M3.6; poi uno per monumento, `monument-<id>`, M4.3).

### Trasformazioni

Posizione (traslazione), rotazione e scala di un oggetto, combinate in una **matrice 4×4**. La matrice "mondo" di un oggetto è il prodotto delle matrici di tutti gli antenati. Three.js ricalcola le matrici a ogni frame (si può disattivare per oggetti statici con `matrixAutoUpdate = false`, utile per gli edifici). Le rotazioni si esprimono con angoli di Eulero (intuitivi) o **quaternioni** (senza ambiguità, usati per interpolare la camera).
Lo **spazio locale** di un oggetto è il suo sistema di riferimento personale, che si muove e ruota con lui. "Tre metri sopra il portale" è una posizione locale della chiesa: resta giusta anche se la chiesa si sposta o ruota, perché la matrice dell'oggetto la porta nello spazio del mondo. Analogia: un percorso relativo rispetto a uno assoluto.
**Dove**: `src/engine/world/monumentLayer.ts` (M4.3: il segnaposto nasce nel suo spazio locale, facciata verso −Z; `rotation.y` lo gira verso l'azimut, `position` lo porta all'ancoraggio; `matrixAutoUpdate = false` perché non si muove; `localToScene` rifà lo stesso conto per campionare il terreno), `src/content/schema/place.ts` (punti di interesse con `"frame": "monument"`: `[destra, su, avanti]` nello spazio locale del monumento, M4.1), `src/engine/world/testScene.ts` (il piano ruotato di −90° attorno a X per stenderlo a terra; solidi alzati di metà altezza), `src/engine/geo/` (azimut → rotazione Y), `src/engine/camera/`.

### Sistema di coordinate

Three.js usa un sistema **destrorso** con **Y verso l'alto**: X a destra, Y in alto, Z verso l'osservatore. Noi abbiamo deciso: 1 unità = 1 metro, X = Est, Y = quota, **Z = Sud** (quindi il Nord è −Z). I dati geografici arrivano in UTM (metri) e vengono convertiti sottraendo un'origine locale.
**Perché conta**: è la fonte più comune di bug "il modello è ruotato/specchiato/sottoterra".
**Dove**: [ADR-0003](adr/0003-sistema-di-coordinate.md), `src/engine/geo/coordinates.ts`, `pipeline/palazzolo_pipeline/geo.py`, origine in `content/world.json`, vettori di test condivisi in `tests/fixtures/geo-vectors.json` (M2.1).

### Render loop

Il ciclo che a ogni frame (fino a 60–120 volte al secondo) aggiorna lo stato (camera, animazioni) e ridisegna. Si basa su `requestAnimationFrame`, che il browser chiama prima di ogni aggiornamento dello schermo. Analogia: un event loop con un "tick" a frequenza fissa; ogni tick ha ~16 ms di budget (a 60 FPS) — sforare significa scatti.
**Nel progetto**: rendering *on demand* (si ridisegna solo se qualcosa è cambiato) per risparmiare batteria: ogni sottosistema dice da `update(dt)` se sta ancora animando, e chi cambia la scena chiama `invalidate()`. `dt` è il tempo dal frame precedente, in secondi: le animazioni lo usano per andare alla stessa velocità a 60 e a 120 Hz (come un rate limiter che ragiona in tempo reale e non in numero di richieste). Con la scheda nascosta il loop si ferma.
**Dove**: `src/engine/core/RenderLoop.ts` (logica), `src/engine/core/browser.ts` (`requestAnimationFrame` reale), `src/engine/core/deterministic.ts` (tempo congelato per i test: ogni frame vede lo stesso istante), `src/engine/core/Engine.ts`, `src/engine/debug/DebugPanel.ts` (FPS e opzione "rendering continuo").

## Oggetti

### Mesh, geometria, materiale

Una **mesh** = **geometria** (la forma: vertici e triangoli) + **materiale** (come la superficie reagisce alla luce: colore, ruvidità, texture). Separarli permette di riusare: 100 lampioni possono condividere una geometria e un materiale. Analogia: geometria = dati, materiale = template di presentazione.
**Dove**: `src/engine/world/testScene.ts` (prime mesh: piano, blocco, colonna, cupola, cono), poi ovunque in `src/engine/world/` e `src/engine/procedural/`. Il colore può anche stare nei vertici (attributo `COLOR_0` in glTF, `vertexColors` in Three.js) e moltiplicare quello del materiale: così superfici di colore diverso condividono un materiale e una draw call (`pipeline/palazzolo_pipeline/roads.py`, M3.5).

### Vertici, triangoli e indici

La GPU disegna solo **triangoli**. Ogni triangolo ha 3 **vertici**; ogni vertice ha attributi (posizione, normale, UV, colore). Per non ripetere i vertici condivisi tra triangoli adiacenti si usa un **index buffer** (lista di indici che compongono i triangoli): come una tabella normalizzata con chiavi esterne invece di righe duplicate. In Three.js: `BufferGeometry` con `BufferAttribute` (array tipizzati, es. `Float32Array`).
**Dove**: `scripts/lib/test-model.ts` (pilastro di prova: 24 vertici, 36 indici), `src/engine/procedural/`, `pipeline/palazzolo_pipeline/terrain/mesh.py` (mesh indicizzata del terreno: prima i vertici della superficie, poi quelli delle gonne), `pipeline/palazzolo_pipeline/extrusion.py` (edifici: oltre a posizione e normale, un attributo dell'applicazione con l'indice dell'edificio; in glTF il suo nome inizia con `_`, `pipeline/palazzolo_pipeline/gltf.py`).

### Normali

Un vettore perpendicolare alla superficie in ogni vertice; serve a calcolare quanta luce riceve. Normali sbagliate (invertite) = facce nere o invisibili. Spigoli vivi richiedono vertici duplicati con normali diverse; superfici morbide condividono le normali (*smooth shading*).
**Dove**: `scripts/lib/test-model.ts` (spigoli vivi: 4 vertici propri per faccia; senso antiorario dei triangoli visti da fuori), `pipeline/palazzolo_pipeline/terrain/mesh.py` (normali del terreno calcolate dalla pendenza del raster e non dai triangoli, uguali tra zone vicine), `pipeline/palazzolo_pipeline/extrusion.py` (edifici: vertici propri per ogni faccia, una normale per faccia, spigoli netti), `src/engine/procedural/solidBuilder.ts` (segnaposto, M4.3: normale per faccia sugli spigoli, normali dei vertici dirette come il raggio su tamburo e cupola, che così sembrano rotondi con 24 lati).

**Normal map e tangenti.** Una *normal map* è una texture che piega le normali pixel per pixel: i giunti tra i conci o le modanature sembrano in rilievo senza aggiungere triangoli. I suoi colori sono direzioni, non colori: va letta in spazio lineare ("Non-Color" in Blender) e codificata con un formato fedele (UASTC), altrimenti la luce risulta sbagliata. Le direzioni sono espresse rispetto alla superficie, e per tradurle servono le **tangenti** (la direzione in cui cresce la coordinata U della texture). Se il file non le contiene, il motore le ricostruisce in modo meno preciso.
**Dove**: `blender/scripts/export_monument.py` (export con le tangenti, M4.4.3), `blender/scripts/monument_rules.py` (spazio colore delle immagini di dati), `scripts/lib/ktx.ts` (UASTC lineare per le texture di dati).

### Solido chiuso

Una mesh **chiusa** (*watertight*, "a tenuta stagna") racchiude un volume senza buchi: ogni spigolo è condiviso da esattamente due triangoli, percorso in versi opposti (uno lo fa da A a B, l'altro da B ad A). Se i triangoli sono tutti antiorari visti da fuori, la somma dei tetraedri "origine–triangolo" (teorema della divergenza) dà il volume con segno positivo: un modo semplice per verificare che le normali guardino all'esterno. Analogia: un vincolo di integrità referenziale verificabile con una query, invece di un controllo a occhio. Conta perché un solido chiuso e ben orientato si illumina correttamente, non mostra fessure da nessuna angolazione e regge bene il backface culling.
**Dove**: `pipeline/palazzolo_pipeline/extrusion.py` (edifici LoD1), verificato in `pipeline/tests/test_extrusion.py` (spigoli e volume); `src/engine/procedural/solidBuilder.ts` (segnaposto, M4.3: ogni pezzo è un solido convesso chiuso; il verso dei triangoli si ricava da un punto interno, verificato in `solidBuilder.test.ts`).

### Generazione procedurale

Costruire una geometria **con il codice, a partire da pochi parametri**, invece di disegnarla in un programma di modellazione. Una chiesa barocca diventa: larghezza, profondità, altezza della facciata, numero di ordini, campanile, cupola. Il generatore applica regole di proporzione fisse (ogni ordine più stretto del 18 %, navata all'85 % della facciata…) e produce sempre la stessa geometria per gli stessi parametri: è una **funzione pura**, testabile come qualunque altra (riquadro che contiene la geometria, determinismo). Analogia: un template che genera HTML dai dati, invece di pagine scritte a mano. Conta perché ogni monumento ha subito una sagoma riconoscibile al posto giusto, prima che esista il modello 3D vero, e aggiungere un luogo resta un lavoro di soli dati.
**Dove**: `src/engine/procedural/churchBaroque.ts` (M4.3, [ADR-0018](adr/0018-segnaposto-procedurali-dei-monumenti.md)), `src/engine/procedural/placeholder.ts` (un generatore per `kind`), `src/engine/procedural/solidBuilder.ts` (scatole, prismi, piramidi, cilindri e cupole uniti in una geometria).

### Fondazione

La parte di un oggetto che scende **sotto il suolo** perché nessun lato resti sospeso dove il terreno è più basso. Il terreno digitale è in pendenza e approssimato da triangoli (vedi [TIN](#tin)): un edificio con la base piatta, posato alla quota di un solo punto, mostrerebbe una fessura sul lato a valle. Si allunga quindi la base fino al punto più basso del terreno sotto l'impronta, più un margine; dove il terreno sale, l'edificio entra nel pendio, come accade nella realtà. Analogia: le fondamenta di una casa su un terreno inclinato.
**Dove**: `pipeline/palazzolo_pipeline/extrusion.py` (edifici: base 1,5 m sotto il punto più basso, [ADR-0013](adr/0013-estrusione-degli-edifici.md)), `src/engine/world/monumentLayer.ts` (segnaposto: il terreno si campiona ogni 2 m sotto l'impronta con la [quota del suolo](#quota-del-suolo), margine 0,5 m, M4.3).

### UV mapping

Le coordinate **UV** (da 0 a 1) dicono quale punto di una texture 2D va su ogni vertice della superficie 3D: come "srotolare" la superficie su un foglio. Necessarie per applicare immagini (pietra, coppi). Coordinate oltre 1 con texture *ripetibili* ripetono il motivo (utile per pareti lunghe).
**Dove**: `scripts/lib/test-model.ts` (UV in metri e texture ripetibile del pilastro di prova), modelli Blender ([asset-pipeline.md](asset-pipeline.md)), materiali degli edifici in M5.

### Texture e mipmap

Una **texture** è un'immagine usata dalla GPU (colore, normali, rugosità). In memoria GPU occupa *larghezza × altezza × 4 byte* se non compressa — una 2048×2048 = 16 MB, anche se il JPEG pesava 500 KB. Le **mipmap** sono versioni ridotte precalcolate (1/2, 1/4…) usate per oggetti lontani: evitano sfarfallio e costano +33% di memoria. Analogia: miniature di un'immagine generate in anticipo.
**Dove**: `src/engine/assets/gltf.ts` (loader KTX2), `scripts/build-test-model.ts` e `scripts/lib/ktx.ts` (texture KTX2 con mipmap generate da `ktx create`; da M4.4.3 per ogni texture dei modelli), `scripts/lib/optimize-model.ts` e `blender/scripts/monument_rules.py` (lato potenza di 2 ed entro il budget, M4.4.3), `src/engine/assets/disposeObject.ts` (texture liberate con i materiali), budget in [performance.md](performance.md).

### Shader

Piccoli programmi eseguiti dalla GPU: il **vertex shader** posiziona ogni vertice sullo schermo, il **fragment shader** calcola il colore di ogni pixel. Three.js li genera automaticamente dai materiali; scriverli a mano (GLSL/WGSL/TSL) serve solo per effetti speciali. Nel prototipo li evitiamo per facilitare un'eventuale migrazione a WebGPU.

## Luce e colore

### Luci

Tipi principali: **ambientale/emisferica** (luce diffusa dal cielo, senza direzione, economica), **direzionale** (il sole: raggi paralleli, può proiettare ombre), **puntiforme** e **spot** (costose, da evitare su mobile in grande numero).
**Nel progetto**: una luce emisferica + un sole direzionale. Per una luce direzionale conta solo la direzione (dalla sua posizione verso il bersaglio), non la distanza.
**Dove**: `src/engine/world/environment.ts` (luci comuni a ogni scena, M2.4.1; da M5.2 configurate con `EnvironmentSettings`: il sole si dà con azimut ed elevazione, `skyDirection` in `src/engine/geo/coordinates.ts`), valori di Palazzolo in `src/app/explore/atmosphere.ts` (sole del mattino d'estate, [ADR-0021](adr/0021-luce-cielo-e-nebbia.md)), configurazione per livello di qualità con le ombre in M5.3.

### Cielo e nebbia

Lo **sfondo** è ciò che il renderer disegna dove non c'è geometria. Una tinta unita non dipende da dove guarda la camera; una texture **equirettangolare** (la proiezione dei planisferi: longitudine in orizzontale, latitudine in verticale) sì: Three.js la converte in una *cube map* (sei facce quadrate, una per direzione) e la disegna su un cubo centrato sulla camera, quindi guardando in alto si vede lo zenit e guardando in basso l'orizzonte. La **nebbia** mescola il colore di ogni pixel con un colore fisso in base alla profondità: lineare (`Fog`, da una distanza `near` a una `far`) o esponenziale (`FogExp2`). Se il colore della nebbia è quello dell'orizzonte dello sfondo, gli oggetti lontani sfumano nel cielo invece di staccarsene; è anche un trucco classico per nascondere il bordo del mondo caricato.
**Dove**: `src/engine/world/environment.ts` (`skyTexture`, nebbia della scena, M5.2), `src/engine/poi/PoiMarkers.ts` (marcatori esclusi dalla nebbia).

### Materiali PBR

*Physically Based Rendering*: materiali descritti da parametri fisici (colore base, metallicità, rugosità) che reagiscono in modo realistico a qualunque luce. È il modello di glTF e di `MeshStandardMaterial`. Le texture **ORM** impacchettano in un'immagine i canali Occlusion, Roughness, Metalness.
**Dove**: `src/engine/world/testScene.ts` (`MeshStandardMaterial` con rugosità alta, come la pietra), `src/engine/world/monumentLayer.ts` (segnaposto: pietra calcarea dorata, rugosità 0,85, senza texture), materiali dei GLB, libreria materiali ([asset-pipeline.md](asset-pipeline.md#nomi)).

### Ombre e shadow map

Per sapere se un punto è in ombra, il renderer disegna la scena anche dal punto di vista della luce in una **shadow map** (una texture di profondità). Costo: un rendering in più per ogni luce che proietta ombre, e risoluzione limitata (ombre "seghettate" se l'area coperta è grande). Su mobile: area piccola, risoluzione bassa, o ombre **precalcolate** (*baked*) nelle texture.
**Dove**: `src/engine/rendering/QualityTier.ts`, M5.

### Spazio colore e tone mapping

Le immagini sono in **sRGB** (spazio non lineare, adatto all'occhio); i calcoli di luce vanno fatti in spazio **lineare**. Three.js converte se si dichiara correttamente lo spazio colore di ogni texture (base color = sRGB, normal/ORM = lineare/"Non-Color" in Blender). Il **tone mapping** comprime luminosità molto alte in un intervallo visualizzabile (come un'esposizione fotografica). Usiamo **Neutral** (Khronos PBR Neutral), che altera il meno possibile tinta e saturazione: conta riconoscere il colore della pietra più dell'effetto cinematografico (ACES, AgX).
**Dove**: `src/engine/rendering/createRenderer.ts`, `scripts/build-test-model.ts` e `scripts/lib/ktx.ts` (texture KTX2 dichiarate sRGB o lineari secondo l'uso, `--assign-tf`), `blender/scripts/monument_rules.py` (spazio colore delle immagini in Blender, M4.4.3).

## Vista

### Camera

Definisce da dove e come si guarda la scena. **Prospettica** (`PerspectiveCamera`: oggetti lontani più piccoli, come l'occhio) o **ortografica** (nessuna prospettiva, come una pianta). Parametri: campo visivo (FOV), rapporto d'aspetto, piani *near* e *far* (oltre i quali nulla è disegnato). Questi parametri definiscono la **matrice di proiezione**, che Three.js non ricalcola da sola: dopo averli cambiati (per esempio l'aspetto quando il canvas si ridimensiona) va chiamato `updateProjectionMatrix()`, altrimenti l'immagine resta deformata.
**Dove**: `src/engine/camera/createCamera.ts` (FOV 50°, near 0,5 m, far 4000 m, con motivazioni), `src/engine/core/Engine.ts` (aspetto al resize), `src/engine/camera/CameraControlsSubsystem.ts` (navigazione in orbita: la camera guarda sempre il bersaglio con `lookAt`), `src/engine/world/testScene.ts` (inquadrature della scena di prova come dati).

### Coordinate sferiche

Un modo di indicare un punto attorno a un centro con **tre numeri diversi da x, y, z**: la distanza dal centro (raggio), l'angolo orizzontale attorno all'asse verticale (*azimut*, θ) e l'inclinazione rispetto alla verticale (*angolo polare*, φ: 0° = dall'alto, 90° = all'orizzonte). Sono le coordinate naturali di una camera che **orbita** attorno a un bersaglio: ruotare = cambiare θ e φ, zoom = cambiare il raggio. Analogia: latitudine e longitudine di un satellite più la sua quota.
**Nel progetto**: i limiti della navigazione sono espressi così: distanza minima e massima, angolo polare massimo sotto 90°, quindi la camera resta sempre più in alto del bersaglio a terra e non finisce sotto il suolo.
**Dove**: `src/engine/camera/cameraView.ts` (`OrbitConstraints`), `src/engine/camera/CameraControlsSubsystem.ts` (configurazione di `OrbitControls`, [ADR-0007](adr/0007-controlli-della-camera.md); i passi da tastiera di M1.5 cambiano azimut e angolo polare di 8° e il raggio del 20%).

### Interpolazione ed easing

**Interpolare** = calcolare i valori intermedi tra un inizio e una fine: con l'interpolazione lineare (*lerp*) a metà del tempo si è a metà strada. L'**easing** è una funzione che deforma il tempo: *ease-in-out* parte piano, accelera e rallenta all'arrivo, come un'auto guidata con calma. Un movimento a velocità costante parte e si ferma di colpo, ed è più faticoso da seguire con lo sguardo. Analogia: il backoff di un retry, una curva che decide *come* distribuire i passi nel tempo.
**Nel progetto**: le transizioni tra bookmark interpolano posizione della camera e punto guardato con un ease-in-out cubico; con `prefers-reduced-motion` non c'è transizione ma un taglio netto. L'**inerzia** (*damping*) dei controlli è un'altra forma di rallentamento graduale: dopo il rilascio la camera scivola e si ferma.
**Dove**: `src/engine/camera/transition.ts` (funzioni pure), `src/engine/camera/CameraControlsSubsystem.ts` (avanzamento a ogni frame con `dt`).

### Frustum e frustum culling

Il **frustum** è il volume visibile dalla camera (una piramide tronca tra *near* e *far*). Il **frustum culling** scarta gli oggetti fuori da questo volume prima di disegnarli: Three.js lo fa automaticamente per ogni mesh usando la sua *bounding sphere*. Per questo unire *troppo* (un'unica mesh enorme) può peggiorare: non viene mai scartata.
**Dove**: `src/engine/world/` (dimensione delle zone e dei blocchi uniti).

### Quota del suolo

"A che altezza è il terreno sotto questo punto?". Si risponde cercando il triangolo della superficie che contiene il punto, visto dall'alto, e interpolando le quote dei suoi tre vertici con le coordinate baricentriche (tre pesi che sommano a 1, come fa la GPU quando disegna). Per non provare tutti i triangoli a ogni domanda li si distribuisce in una **griglia uniforme** di celle: come un indice in un database, si consulta solo la cella del punto. Serve a tenere la camera sopra i pendii e, più avanti, a posare oggetti sul terreno.
**Dove**: `src/engine/world/groundHeight.ts` (M2.4.2, celle da 20 m, gonne escluse), `src/engine/camera/CameraControlsSubsystem.ts` (`keepAboveGround`: la camera resta almeno 2 m sopra il suolo), `src/engine/world/monumentLayer.ts` (M4.3: quota dell'ancoraggio e punto più basso sotto l'impronta di un monumento; per questo la zona mette in scena i monumenti dopo il terreno).

### Depth buffer e z-fighting

Il **depth buffer** memorizza per ogni pixel la distanza della superficie più vicina, così le superfici dietro restano nascoste. Due superfici quasi coincidenti (strada e terreno) "litigano" e sfarfallano: **z-fighting**. Soluzioni: sollevare leggermente la strada, `polygonOffset`, rapporto *near/far* non eccessivo.
Il conflitto può nascere anche tra due superfici della stessa quota che si sovrappongono (due strade a un incrocio): la soluzione più robusta è non farle sovrapporre affatto.
Il **polygon offset** è un'opzione del materiale che, solo al momento del confronto delle profondità, sposta un po' la superficie verso la camera (valori negativi) o lontano (positivi). Lo spostamento cresce con l'inclinazione della superficie rispetto allo sguardo (*factor*) e con la precisione del depth buffer (*units*). La geometria non cambia: cambia solo chi "vince" il confronto. È uno stato della GPU, non uno shader diverso: non costa programmi in più.
**Dove**: `pipeline/palazzolo_pipeline/roads.py` (M3.5, [ADR-0015](adr/0015-strade-drappeggiate.md): strade ritagliate sui triangoli del terreno e alzate di 0,2 m, generi senza sovrapposizioni; il conto della precisione del depth buffer è nel commento di `ROAD_LIFT_M`), `src/engine/world/modelLayers.ts` (M3.6, [ADR-0016](adr/0016-layer-delle-zone-nel-motore.md): `placeDraped` con polygon offset −1/−4 su una copia del materiale delle strade), configurazione della camera (`src/engine/camera/createCamera.ts`: rapporto far/near 8000), `src/engine/procedural/churchBaroque.ts` (M4.3: niente facce sullo stesso piano e con lo stesso verso fra i pezzi uniti; le cornici finiscono 0,1 m prima del retro della facciata, il fusto delle torri dentro la loro cornice).

### Device pixel ratio

Rapporto tra pixel fisici e pixel CSS (2–3 sui telefoni). Renderizzare a piena densità su un telefono con DPR 3 significa 9 volte i pixel di DPR 1: è il primo parametro da limitare per le prestazioni. Il canvas ha quindi due dimensioni: quella CSS (quanto spazio occupa nella pagina) e quella interna in pixel reali (`larghezza CSS × pixel ratio`), che decide la nitidezza e il costo.
**Dove**: `src/engine/rendering/QualityTier.ts` (limiti per livello: 1 / 1,5 / 2), `src/engine/rendering/viewport.ts`, `src/engine/rendering/ViewportSubsystem.ts`, `src/engine/core/Engine.ts` (DPR fisso a 1 in modalità deterministica, per i test visivi).

### Raycasting

Lanciare un raggio (dalla camera attraverso il punto toccato sullo schermo) e trovare quali oggetti interseca. Serve per selezionare oggetti col mouse/tocco e per misurare la quota del terreno sotto un punto. Analogia: una query spaziale "cosa c'è lungo questa linea?".
**Dove**: `src/engine/picking/PickingSubsystem.ts` (tocco distinto dal trascinamento, coordinate normalizzate del dispositivo da −1 a 1), `src/engine/core/Engine.ts` (`pickPoi`: `Raycaster.setFromCamera`), `src/engine/poi/PoiMarkers.ts` (intersezione con i soli marcatori, M4.5.1).

### Sprite e billboard

Uno **sprite** è un quadrato sempre rivolto verso la camera, come un cartello che si gira per farsi leggere: il *billboard*. Three.js lo disegna con un solo materiale (`SpriteMaterial`) e due triangoli. Con `sizeAttenuation: false` non rimpicciolisce con la distanza: la sua scala si esprime in frazione dell'altezza dello schermo, quindi lo si dimensiona in pixel a partire dalla matrice di proiezione della camera. Con `depthTest: false` ignora il depth buffer e resta visibile anche dietro un muro. Ogni sprite è una draw call: per centinaia di marcatori si usano istanze o `Points`.
**Dove**: `src/engine/poi/PoiMarkers.ts` (marcatori dei punti di interesse, M4.5.1).

## Asset

### glTF e GLB

**glTF 2.0** è lo standard Khronos per trasmettere scene 3D: JSON per la struttura + buffer binari per geometrie/texture. **GLB** è la versione in un unico file binario. È "il JPEG del 3D": Blender lo esporta, Three.js lo carica con `GLTFLoader`. Supporta estensioni (compressione, materiali avanzati).
**Dove**: `src/engine/assets/gltf.ts` (caricamento, una scena per file, copie con `instantiateModel`), `scripts/build-test-model.ts` (scrittura con glTF Transform), `public/models/test-pillar.glb`, `pipeline/palazzolo_pipeline/gltf.py` (scrittura in Python, byte per byte: intestazione, blocco JSON, blocco BIN; buffer, bufferView e accessor spiegati nel commento iniziale, [ADR-0011](adr/0011-output-della-pipeline.md)), `public/world/terrain/` (terreno delle zone), `src/engine/world/terrainLayer.ts` (terreno di una zona in scena, M2.4.1), `src/engine/world/ZoneManager.ts` (caricamento delle zone, M2.5), `src/engine/world/monumentLayer.ts` (modello di un monumento al posto del segnaposto, M4.4), `scripts/lib/optimize-model.ts` (validazione con glTF-Validator di Khronos, M4.4.3), `blender/scripts/export_monument.py` (export da Blender).

### Compressione: meshopt e KTX2

**meshopt** (`EXT_meshopt_compression`) comprime le geometrie e si decomprime molto velocemente nel browser. **KTX2/Basis Universal** è un formato di texture che resta **compresso anche nella memoria GPU** (a differenza di PNG/JPEG), riducendo memoria e tempo di caricamento; viene "transcodificato" al formato supportato dal dispositivo. Entrambi richiedono decoder WebAssembly.
**Dove**: `scripts/build-test-model.ts` (compressione), `scripts/lib/meshopt.ts` e `scripts/compress-glb.ts` (meshopt senza perdita dei GLB degli edifici, chiamato dalla pipeline: `pipeline/palazzolo_pipeline/compression.py`, [ADR-0014](adr/0014-compressione-dei-glb-del-mondo.md)), `src/engine/assets/gltf.ts` (decoder; il worker Basis servito come file, [ADR-0008](adr/0008-caricamento-degli-asset.md)), CSP in [security.md](security.md#header-http); `scripts/lib/optimize-model.ts` e `scripts/lib/ktx.ts` (modelli da Blender con `npm run assets:build`, M4.4.3: ETC1S per le texture di colore, UASTC per quelle di dati, meshopt senza perdita, [ADR-0019](adr/0019-sostituzione-dei-segnaposto-con-modelli-glb.md)).

### Quantizzazione

Salvare i numeri dei vertici come **interi piccoli** invece che come float32: per esempio una posizione come numero di centimetri (uint16, 2 byte) da un'origine, invece che metri in virgola mobile (4 byte). Il file dice alla GPU come tornare ai metri con la trasformazione del nodo (traslazione = origine, scala = passo), quindi lo shader non cambia. Si perde precisione, ma in modo controllato: con passo di 1 cm l'errore massimo è mezzo centimetro. Analogia: salvare i prezzi in centesimi (`int`) invece che in euro (`float`). Oltre a dimezzare i byte, gli interi hanno sequenze ripetitive che meshopt comprime molto meglio dei float. In glTF serve l'estensione `KHR_mesh_quantization`.
Conseguenza nel motore: la scala sta sul nodo, quindi va messo in scena il modello intero e non la sola geometria, altrimenti appare cento volte più grande.
**Dove**: `pipeline/palazzolo_pipeline/gltf.py` (`quantize_positions`, M3.4, [ADR-0014](adr/0014-compressione-dei-glb-del-mondo.md)), `pipeline/palazzolo_pipeline/building_layer.py` e `roads.py` (passo di 1 cm per edifici e strade), `src/engine/world/modelLayers.ts` (copia dell'intero modello, nodi compresi, M3.6), `scripts/build-test-model.ts` (normali del modello di prova), `scripts/lib/optimize-model.ts` (modelli da Blender quantizzati da gltfpack, M4.4.3: posizioni a 14 bit, normali a 8, UV a 12 con la scala in `KHR_texture_transform`).

## Prestazioni

### Draw call

Ogni volta che la CPU chiede alla GPU di disegnare un gruppo di triangoli con un certo materiale è una **draw call**. Il costo non è tanto nei triangoli quanto nella preparazione di ogni chiamata. Analogia perfetta: il **problema N+1 delle query**. 1000 edifici come 1000 mesh = 1000 draw call (lento su mobile); uniti in una mesh = 1 draw call. Budget: ≤ 100 su mobile.
**Dove**: `src/engine/rendering/RendererSubsystem.ts` (`RenderStats`: draw call e triangoli dell'ultimo frame), pannello di debug `?debug` (`src/engine/debug/`), merge in pipeline (`building_layer.py`: una mesh e un materiale per zona, una draw call), budget per zona contati sui GLB (`scripts/lib/glb.ts`, M3.4), segnaposto dei monumenti in una geometria sola, una draw call ciascuno (`src/engine/procedural/solidBuilder.ts`, M4.3), verifica in E2E (`renderer.info.render.calls`).

### Instancing

Disegnare **molte copie della stessa geometria e materiale** con posizioni diverse in **una sola draw call** (`InstancedMesh`): la GPU riceve una geometria e una lista di matrici. Analogia: un *prepared statement* eseguito con molti set di parametri in batch. Ideale per lampioni, panchine, alberi.
**Dove**: layer `props` (M5).

### Merge e BatchedMesh

**Merge**: unire più geometrie *diverse* con lo stesso materiale in un'unica geometria statica (una draw call, ma non si possono più muovere singolarmente). **BatchedMesh**: via di mezzo di Three.js — geometrie diverse, stesso materiale, una draw call, ma ogni elemento resta indirizzabile e scartabile singolarmente dal culling.
**Dove**: edifici per zona (`pipeline/palazzolo_pipeline/building_layer.py`, M3.3: merge in pipeline, con l'indice dell'edificio per vertice che conserva l'identità dei singoli edifici), pezzi di un segnaposto (`src/engine/procedural/solidBuilder.ts`, M4.3: merge nel browser, una geometria per monumento), parti dei modelli Blender con lo stesso materiale (gltfpack in `scripts/lib/optimize-model.ts`, M4.4.3), eventuali elementi in M5.

### LOD

*Level of Detail*: più versioni dello stesso oggetto con dettaglio decrescente, scelte in base alla distanza dalla camera (`THREE.LOD`). Analogia: servire una miniatura invece dell'immagine originale quando è piccola sullo schermo. Va usato dove misurato utile (monumenti complessi), non ovunque.
**Dove**: monumenti (`-lod0/1/2` in Blender), `src/engine/world/`; anche le zone sono una forma di LOD "a blocchi".

### Streaming delle zone

Tenere in memoria solo le parti del mondo vicine alla camera, caricandole e scaricandole mentre ci si muove: come la paginazione di una query, si tiene solo la "pagina" che serve. La vicinanza si misura fino alla **scatola** della zona (AABB, *axis-aligned bounding box*: il parallelepipedo allineato agli assi che la contiene), con due raggi. Si carica entro il primo e si scarica oltre il secondo, più grande: la fascia fra i due è l'**isteresi**, come in un termostato che accende a 19° e spegne a 21°, e impedisce che chi si muove sul confine provochi un carica/scarica a ogni frame.
**Dove**: `src/engine/world/zoneStreaming.ts` (distanza dalla scatola, raggi, isteresi), `src/engine/world/ZoneManager.ts` (stati delle zone, annullamento all'arrivo dei caricamenti non più necessari), `src/app/explore/scenes.ts` (raggi del mondo: 1100 e 1300 m), [ADR-0012](adr/0012-streaming-delle-zone.md).

### Dispose

Le risorse GPU (geometrie, texture, materiali, render target) **non vengono liberate dal garbage collector** di JavaScript: bisogna chiamare `dispose()`. `scene.remove(obj)` toglie l'oggetto dalla scena ma lascia la memoria occupata. Analogia: connessioni a un database o file aperti — il GC non le chiude per te in modo affidabile; serve un `close()` esplicito (o un context manager). Con risorse condivise serve il **reference counting**: si libera solo quando nessuno le usa più.
**Dove**: `src/engine/core/Subsystem.ts` (contratto), `src/engine/core/SubsystemGroup.ts` (ordine inverso, errori), `src/engine/world/testScene.ts` (libera geometrie e materiali di un sottoalbero, una volta sola ciascuno), `src/app/explore/session.ts` (motore liberato quando si lascia la pagina, anche se sta ancora caricando), `src/engine/assets/AssetManager.ts` (reference counting: l'ultimo `release()` libera il modello), `src/engine/assets/disposeObject.ts` (geometrie, materiali e texture), `src/engine/core/Engine.ts` (cache svuotata prima del renderer), `src/engine/world/ZoneManager.ts` (zone scaricate: layer ritirati e handle restituiti; caricamenti arrivati dopo l'uscita o la chiusura restituiti subito; se un file di una zona fallisce, quelli arrivati vengono restituiti), `src/engine/world/modelLayers.ts` (il layer drappeggiato libera le copie dei materiali che possiede, non quelli della cache), `src/engine/world/monumentLayer.ts` (il segnaposto possiede geometria e materiale, creati in memoria, e li libera con la zona, M4.3, oppure appena il modello GLB lo sostituisce, M4.4; la copia del modello torna alla cache con `release()`), test di memoria `tests/e2e/memory.spec.ts` (anche dieci andate e ritorno fra zone vicine e lontane).

### Precisione float32

La GPU usa numeri `float32` (~7 cifre significative). Coordinate grandi come quelle UTM (4 100 000 m) perdono i decimali: vertici che tremano. Per questo lavoriamo in coordinate locali vicine all'origine.
**Dove**: [ADR-0003](adr/0003-sistema-di-coordinate.md).

## Dati geografici

### DEM, DTM, DSM

**DEM** (*Digital Elevation Model*): griglia di quote, termine generico. **DTM** (*Terrain*): quota del suolo nudo, senza edifici né alberi — quello che ci serve. **DSM** (*Surface*): include edifici e vegetazione (Copernicus GLO-30 è un DSM). La **risoluzione** (10 m, 2 m) è la distanza tra due punti della griglia.
**Dove**: [data-pipeline.md](data-pipeline.md), `pipeline/palazzolo_pipeline/terrain/raster.py` (campionamento del DEM sui nodi di una griglia UTM 33N per zona, M2.3.1).

### TIN

*Triangulated Irregular Network*: superficie fatta di triangoli di dimensione variabile, più fitti dove il terreno cambia e più radi dove è piatto. Rispetto a una griglia regolare usa molti meno triangoli a parità di errore. Si costruisce per **inserimento greedy**: si triangola un primo insieme di punti, si misura dove la superficie si discosta di più dai dati, si aggiunge lì un punto e si ripete. La **triangolazione di Delaunay** sceglie, per un insieme di punti, i triangoli più "regolari" possibili (nessun punto cade dentro il cerchio passante per i vertici di un triangolo), evitando triangoli lunghi e sottili.
**Dove**: `pipeline/palazzolo_pipeline/terrain/mesh.py` (M2.3.2, [ADR-0010](adr/0010-mesh-del-terreno.md): soglia 0,25 m, tutti i nodi del bordo mantenuti perché zone vicine combacino).

### Gonne (skirts)

Una striscia di triangoli verticali che scende dal bordo di una mesh di terreno. Se tra due pezzi di terreno resta una fessura (bordi con vertici diversi, arrotondamenti, livelli di dettaglio diversi), attraverso la fessura si vede la gonna, del colore del terreno, invece del cielo. I vertici della gonna hanno la stessa normale del bordo da cui scendono, così la luce non li distingue.
**Dove**: `pipeline/palazzolo_pipeline/terrain/mesh.py` (`_skirts`, profondità 2 m).

### LoD1 ed estrusione

**LoD** (*Level of Detail*) nella convenzione CityGML indica quanto è dettagliato un edificio: LoD0 è l'impronta, **LoD1** è un blocco con tetto piano, LoD2 aggiunge la forma dei tetti, LoD3 facciate e aperture. L'**estrusione** è l'operazione che produce un LoD1: si prende il poligono dell'impronta e lo si "alza" fino a un'altezza, ottenendo pareti verticali più tetto e fondo. Su un pendio bisogna scegliere da quale quota partire: qui la base è sotto il punto più basso del suolo (una fondazione nascosta) e il tetto almeno 2,5 m sopra il più alto. Non va confuso con il LOD di rendering (più versioni della stessa mesh a seconda della distanza, voce [LOD](#lod)).
**Dove**: `pipeline/palazzolo_pipeline/extrusion.py` (M3.3, [ADR-0013](adr/0013-estrusione-degli-edifici.md)), `pipeline/palazzolo_pipeline/building_layer.py` (un GLB per zona).

### Proiezione UTM

La Terra è (quasi) una sfera; le mappe sono piane. Una **proiezione** trasforma longitudine/latitudine in coordinate piane in metri. **UTM** divide il mondo in fusi di 6°; Palazzolo è nel fuso **33N** (EPSG:32633). In un'area di pochi km la distorsione è trascurabile e si può misurare in metri con semplici sottrazioni.
**Dove**: [ADR-0003](adr/0003-sistema-di-coordinate.md), `pipeline/palazzolo_pipeline/geo.py`.
