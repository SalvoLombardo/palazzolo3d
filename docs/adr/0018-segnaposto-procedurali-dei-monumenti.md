# ADR-0018: Segnaposto procedurali dei monumenti

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza nuova, reversibile)
- **Collegati:** [roadmap M4.3](../roadmap.md), [ADR-0003](0003-sistema-di-coordinate.md), [ADR-0013](0013-estrusione-degli-edifici.md), [ADR-0016](0016-layer-delle-zone-nel-motore.md), [ADR-0017](0017-modello-dei-contenuti-dei-luoghi.md), [architettura §8](../architecture.md#8-segnaposto-e-sostituzione-con-modelli-glb), [convenzioni degli asset](../asset-pipeline.md)

## Contesto

I luoghi (M4.2) dichiarano un monumento con ancoraggio, azimut della facciata e misure di un segnaposto `church-baroque`. I modelli Blender arriveranno più avanti (M4.4, M5). Nel frattempo il motore deve mostrare al posto giusto una sagoma riconoscibile e proporzionata.

Restavano da decidere:

- dove e come generare la geometria;
- in che sistema di riferimento locale, cioè dove sta il "davanti" del segnaposto;
- come posarlo su un terreno in pendenza;
- come farlo arrivare al motore, che non importa i contenuti;
- che cosa fare dell'edificio OSM che rappresenta la stessa chiesa, oggi estruso nel layer degli edifici.

## Opzioni considerate

**Dove generare la geometria**

1. **Nella pipeline Python**, come GLB per monumento.
   - Contro: un file e una richiesta in più per ogni monumento, per una geometria di pochi kB che si calcola in meno di un millisecondo.
   - Contro: cambiare una misura nei contenuti richiederebbe di rigenerare il mondo.
2. **Nel motore, al caricamento della zona** (scelta).
   - Pro: nessun file. Il segnaposto segue subito i contenuti.
   - Pro: è lo stesso posto in cui M4.4 sceglierà fra modello e segnaposto.

**Come costruire la geometria**

1. **Primitive di Three.js** (`BoxGeometry`, `CylinderGeometry`…) unite con `mergeGeometries`.
   - Contro: geometrie indicizzate con UV da togliere prima di unirle.
   - Contro: niente prismi a "casetta", piramidi a base rettangolare o mezze sfere chiuse; andrebbero comunque scritti a mano.
2. **Un costruttore proprio di solidi convessi** (scelta, `solidBuilder.ts`).
   - Ogni pezzo (scatola, prisma, piramide, cilindro, cupola) aggiunge facce convesse.
   - Il verso di ogni triangolo si ricava da un punto interno al pezzo: una regola sola, verificata nei test, invece dell'ordine dei vertici scritto a mano per ogni faccia.
   - Il risultato è una geometria non indicizzata con posizione e normale, cioè una mesh e una draw call per monumento.

**Davanti del segnaposto**

1. **Facciata verso −Z**, la convenzione di `azimuthToYaw`.
   - Contro: le convenzioni degli asset ([asset-pipeline.md](../asset-pipeline.md)) e la specifica glTF mettono il davanti di un modello su +Z (−Y in Blender). Segnaposto e modello avrebbero avuto rotazioni diverse.
2. **Facciata verso +Z** (scelta), con la nuova `modelYaw(azimut)` = `azimuthToYaw(azimut + 180)`.
   - Pro: il GLB prenderà il posto del segnaposto con la stessa trasformazione.
   - Pro: la destra di chi guarda la facciata è +X, quindi un punto di interesse `[destra, su, avanti]` (ADR-0017) è già una coordinata locale.

   `azimuthToYaw` resta com'è: è condivisa con Python e con i vettori di test, e vale per oggetti rivolti a −Z.

**Quota**

1. **Quota dell'ancoraggio, base piatta.**
   - Contro: sul lato a valle resterebbe una fessura fra chiesa e terreno.
2. **Fondazione** (scelta), come per gli edifici (ADR-0013).
   - Si campiona il terreno ogni 2 m sotto l'impronta, ruotata e traslata come la chiesa.
   - La base scende fino al punto più basso, più 0,5 m.
   - Dove il terreno sale, la chiesa entra nel pendio.

**Edificio OSM della chiesa**

1. **Nasconderlo nel motore**, cercandone l'id nell'attributo per vertice degli edifici (M3.3.2).
   - Contro: shader o geometria da modificare a ogni caricamento, per un dato che non cambia.
2. **Escluderlo nella pipeline** (scelta).
   - `build` legge `content/places/*/place.json` (convalidati con `place.schema.json`) e lascia fuori gli edifici indicati in `monument.osm`.
   - Un riferimento che non trova l'edificio nell'estratto ferma la build, invece di lasciare un doppione.

## Decisione

- **Generatori** in `src/engine/procedural/`:
  - `solidBuilder.ts`: il costruttore di solidi convessi;
  - `churchBaroque.ts`: misure derivate da costanti di proporzione, documentate nel codice;
  - `placeholder.ts`: un generatore per `kind`, con una tabella che TypeScript obbliga a completare quando si aggiunge un tipo.
- **`church-baroque`**, nello spazio locale (origine al centro della base della facciata, facciata verso +Z):
  - facciata a `orders` ordini, ognuno più stretto del 18 % e chiuso da una cornice;
  - timpano, oppure la torre centrale;
  - navata a capanna larga l'85 % della facciata;
  - campanile `left`/`right` accanto alla facciata, o `centre` sopra di essa, con cornice e cuspide;
  - cupola facoltativa su tamburo, con lanterna.

  Nessuna coppia di facce sullo stesso piano con lo stesso verso, per evitare lo z-fighting.
- **Regola nello schema**: una torre `centre` deve essere più alta della facciata (`refine` di `ChurchBaroqueSchema`). Il generatore rifiuta comunque parametri assurdi con `RangeError`.
- **Messa in scena** (`src/engine/world/monumentLayer.ts`):
  - `WorldZone.monuments` riceve `WorldMonument` (id, ancoraggio x/z di scena, azimut, parametri);
  - il `ZoneManager` li mette in scena dopo i layer, perché la quota del suolo contenga già il terreno;
  - ogni monumento è una `Mesh` di nome `monument-<id>`, con `matrixAutoUpdate = false`;
  - geometria e materiale (`MeshStandardMaterial`, calcare dorato) appartengono al layer e si liberano con la zona.
- **App** (`src/app/explore/places.ts`, `scenes.ts`):
  - i luoghi si importano in build con `import.meta.glob`, importando solo il tipo `Place`, così Zod non entra nel bundle;
  - la pagina Esplora li convalida in build con `parsePlace`;
  - `worldZones` converte l'ancoraggio da UTM a scena con l'origine del manifest e rifiuta un luogo in una zona assente.
- **Pipeline**: `palazzolo_pipeline/places.py` (`monument_buildings`) e l'opzione `--places-dir` di `build`. Il mondo è rigenerato: cambiano solo gli edifici di Piazza del Popolo e di Piazza San Paolo.

## Conseguenze

- **Test.**
  - Vitest:
    - ogni pezzo del costruttore è chiuso verso l'esterno;
    - riquadro della chiesa uguale alle misure, determinismo, una geometria senza gruppi;
    - posizione dei campanili e altezza di cupola e torri; parametri rifiutati;
    - posa su terreno piano e inclinato; `dispose`;
    - `modelYaw`; monumenti assegnati alle zone; GLB degli edifici senza le due chiese.
  - pytest: lettura dei luoghi, riferimento mancante che ferma la build.
  - E2E: draw call e triangoli del mondo includono i segnaposto; il test di memoria conta anche le loro geometrie.
  - Regressione visiva: un test per ogni inquadratura `visualTest` dei luoghi, generato dai contenuti; riferimenti del mondo rigenerati in Docker.
- **Prestazioni.** Il segnaposto più complesso (tre ordini, torre e cupola) ha 540 triangoli; San Sebastiano e San Paolo ne hanno 118 ciascuno. Nella vista d'insieme sono due draw call in più. Il chunk del viewer contiene i tre `place.json` (pochi kB).
- **Limiti.**
  - Le proporzioni sono generiche: San Sebastiano e San Paolo hanno una sagoma plausibile, non fedele. Le misure sono stime (`content/README.md`).
  - Niente aperture, lesene, statue né scalinate: il dettaglio arriverà con i modelli veri.
- **Da rivedere se:**
  - servirà un segnaposto di un altro tipo (campanile isolato, fontana): un nuovo membro dell'unione e del registro;
  - i segnaposto diventeranno molti per zona: allora conviene unirli in una geometria per zona, come gli edifici.
