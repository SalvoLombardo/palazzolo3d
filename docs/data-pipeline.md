# Pipeline dei dati geografici

> Stato: **progetto** (implementazione da M0.3 e M2–M3). Sistema di coordinate in [ADR-0003](adr/0003-sistema-di-coordinate.md).

## Obiettivo

Trasformare dati pubblici (DEM per il terreno, OpenStreetMap per edifici e strade) in file GLB pronti per il browser, **in modo riproducibile**: chiunque, rieseguendo la pipeline con gli stessi input, deve ottenere file identici byte per byte.

## Panoramica

```mermaid
flowchart LR
  subgraph Fonti
    TIN[(TINITALY 1.1<br/>10 m · CC BY 4.0)]
    SITR[(DTM SITR 2 m<br/>licenza da verificare)]
    OVP[(Overpass API<br/>query con data fissa)]
  end

  subgraph fetch["1 · fetch"]
    RAW[data/raw/<br/>file originali<br/>+ sha256]
  end

  subgraph prepare["2 · prepare"]
    DEMW[DEM di lavoro<br/>EPSG:32633 · GeoTIFF]
    GJ[GeoJSON puliti<br/>EPSG:32633]
  end

  subgraph build["3 · build"]
    TER[terreno TIN<br/>per zona]
    BLD[edifici estrusi<br/>per zona e materiale]
    RD[strade drappeggiate]
  end

  subgraph out["4 · export"]
    GLB[public/world/*.glb]
    MAN[public/world/manifest.json]
    ODBL[output/odbl/*.geojson<br/>ODbL]
  end

  TIN --> RAW
  SITR -.-> RAW
  OVP --> RAW
  RAW --> DEMW & GJ
  DEMW --> TER
  DEMW --> BLD
  GJ --> BLD & RD
  DEMW --> RD
  TER & BLD & RD --> GLB --> MAN
  GJ --> ODBL
```

## Strumenti

| Strumento | Ruolo | Perché |
|---|---|---|
| Python 3.14 + **uv** | Ambiente e dipendenze, `uv.lock` | Riproducibilità, velocità; competenza esistente |
| **pyproj** | Riproiezioni (PROJ) | Standard de facto |
| **rasterio** (GDAL) | Lettura/scrittura raster, ricampionamento | Standard de facto per GeoTIFF |
| **shapely** 2 | Geometrie vettoriali: validità, buffer, semplificazione | Veloce (vettorizzato), API chiara |
| **numpy** | Calcoli su griglie | — |
| **scipy** | Triangolazione di Delaunay per la TIN del terreno | Meno triangoli a parità di errore, con i bordi delle zone imposti ([ADR-0010](adr/0010-mesh-del-terreno.md); pydelatin scartato perché non li permette) |
| **trimesh** (valutato per M3) | Estrusione e unione degli edifici | Operazioni geometriche pronte; la scrittura del GLB resta nostra ([ADR-0011](adr/0011-output-della-pipeline.md)) |
| **jsonschema** | Validazione del manifest con gli schemi esportati da Zod | Contratto unico TS/Python ([ADR-0004](adr/0004-contenuti-data-driven-validati-da-schema.md)) |
| **pytest** (+ hypothesis) | Test | Vedi [testing.md](testing.md) |
| **ruff**, **mypy** (strict) | Lint, formattazione, tipi | Stessa disciplina del codice TS |

Le versioni esatte sono fissate in `pipeline/uv.lock`. La lista è indicativa: ogni libreria aggiunta va motivata nella PR (principio delle dipendenze minime). Alternative valutate e scartate per ora: OSMnx (comodo ma porta con sé molte dipendenze, ci serve una piccola parte), GDAL da riga di comando (meno testabile del codice Python).

## Struttura prevista

```text
pipeline/
├── pyproject.toml
├── uv.lock
├── config/
│   └── palazzolo.toml          # fonti, parametri (altezza di piano, tolleranze…); AOI e zone in content/world.json
├── palazzolo_pipeline/
│   ├── cli.py                  # comandi: fetch, prepare, build, validate
│   ├── geo.py                  # conversioni (stessa convenzione di src/engine/geo)
│   ├── sources/
│   │   ├── tinitaly.py
│   │   ├── sitr.py
│   │   └── overpass.py
│   ├── terrain/
│   │   ├── raster.py           # DEM → raster di lavoro per zona (M2.3.1)
│   │   ├── mesh.py             # TIN adattiva con gonne (M2.3.2)
│   │   └── build.py            # raster → mesh → GLB della zona (M2.3.3)
│   ├── buildings.py            # impronte valide e altezze con la fonte (M3.2)
│   ├── extrusion.py            # impronta → solido LoD1 chiuso posato sul terreno (M3.3)
│   ├── building_layer.py       # GeoJSON ODbL → GLB degli edifici della zona (M3.3)
│   ├── roads.py                # nastri stradali drappeggiati sulla mesh del terreno (M3.5)
│   ├── layers.py               # ciò che un layer della zona consegna a `build`
│   ├── gltf.py                 # scrittura GLB deterministica (M2.3.3), quantizzazione (M3.4)
│   ├── compression.py          # compressione meshopt con Node: scripts/compress-glb.ts (M3.4)
│   └── manifest.py             # manifest del mondo: schema, regole, controllo dei file (M2.3.3)
├── data/                       # NON versionato (.gitignore), tranne manifest.lock.json
│   ├── raw/
│   ├── work/
│   └── manifest.lock.json      # sha256 e data di ogni file scaricato — versionato
├── output/
│   └── odbl/                   # GeoJSON derivati da OSM — versionati, licenza ODbL
└── tests/
    └── fixtures/               # piccoli DEM sintetici, estratti OSM minimi
```

Comandi previsti:

```bash
uv run palazzolo-pipeline fetch           # scarica le fonti, verifica i checksum
uv run palazzolo-pipeline prepare         # raster di lavoro per zona (riproiezione e ritaglio del DEM)
uv run palazzolo-pipeline extract-osm     # GeoJSON di edifici e strade dallo snapshot OSM, in output/odbl/ (ODbL)
uv run palazzolo-pipeline build           # GLB di terreno, edifici e strade di tutte le zone + public/world/manifest.json
uv run palazzolo-pipeline build --zone piazza-del-popolo   # una zona; le altre restano nel manifest
uv run palazzolo-pipeline validate        # manifest contro lo schema, impronte dei file, origine
```

## Riproducibilità

1. **Input fissati**: ogni file scaricato è registrato in `data/manifest.lock.json` con URL, data e sha256. Se il checksum cambia (la fonte è stata aggiornata), la pipeline si ferma e chiede un aggiornamento esplicito del lock.
2. **OSM con data fissa** (M3.1.1, `sources/overpass.py`): la query Overpass usa l'impostazione `[date:"AAAA-MM-GGT00:00:00Z"]` (dati *come erano* in quella data; oggi `2026-12-01T00:00:00Z`, sezione `[osm]` di `config/palazzolo.toml`). Aggiornare OSM = cambiare la data in configurazione, in una PR dedicata con confronto visivo.
   - Query: vie e multipoligoni `building`, vie `highway`, con tutti i nodi referenziati; `out body` (tag sì, metadati di modifica e nomi utente no). Il riquadro è l'area di interesse convertita in WGS84 e arrotondata verso l'esterno a 1e-5°.
   - Lo snapshot si **normalizza** prima del checksum: la risposta di Overpass contiene l'istante dell'ultimo aggiornamento del database e la versione del server, che cambiano a ogni chiamata. Si tengono solo gli elementi, ordinati per tipo e id, in JSON a formato fisso. Verificato sul server vero: due download dello stesso snapshot hanno lo stesso sha256.
   - Nel lock l'"URL" è la query completa (GET `interpreter?data=…`): cambiare data, riquadro o tipi di elementi richiede `fetch --update-lock`.
   - Overpass è un servizio pubblico condiviso e sotto carico risponde 429 o 502: il download ritenta fino a 4 volte con attese crescenti (10, 20, 30 s), solo per questi errori e solo prima che arrivino dati. Lo User-Agent contiene solo nome e versione dello strumento.
   - Lo snapshot (circa 1,4 MB, `data/raw/osm-palazzolo.json`) non si versiona; si versionano i GeoJSON derivati sotto ODbL (M3.1.2).
   - **GeoJSON ODbL** (M3.1.2, `osm_export.py`, comando `extract-osm`): `output/odbl/buildings.geojson` (vie chiuse come `Polygon`, multipoligoni come `MultiPolygon` con gli anelli ricomposti dalle vie membro e i cortili assegnati al bordo che li contiene), `roads.geojson` (`LineString`) e `LICENSE` con l'avviso ODbL e l'attribuzione.
     - Ogni feature ha `id` e `properties.osm_id` (`way/123`, `relation/456`) e tutti i tag OSM.
     - Coordinate WGS84 arrotondate a 1e-7° (circa 1 cm); anelli orientati come chiede la RFC 7946 (bordo esterno antiorario, cortili orari).
     - Una feature per riga, feature ordinate per id: i diff mostrano solo gli elementi cambiati, e due esecuzioni danno gli stessi byte.
     - Gli elementi che non formano un poligono (via di edificio aperta, anello che non si chiude, membro mancante) vengono scartati con un avviso che ne dice il motivo: non fermano la pipeline.
     - Snapshot del 2026-12-01: 1368 edifici (3 multipoligoni), 777 strade, nessuno scarto; circa 840 KB in tutto.
3. **Ordinamento e arrotondamento**: le feature sono ordinate per id; le coordinate arrotondate al centimetro prima dell'export; nessun timestamp dentro i GLB.
4. **Versione della pipeline** scritta nel manifest del mondo.
5. **Test di determinismo**: due esecuzioni sugli stessi input producono file con lo stesso hash.

**Cosa si versiona**: codice, configurazione, `manifest.lock.json`, GeoJSON ODbL, e i **GLB generati** in `public/world/` (pochi MB in totale per il prototipo: averli nel repository rende la build del sito indipendente dalla pipeline e dai servizi esterni). Se il peso crescesse oltre ~50 MB si passerà a Git LFS o a un bucket di artefatti (nuovo ADR).

## Formati intermedi

| Fase | Formato | Perché |
|---|---|---|
| DEM di lavoro | GeoTIFF Float32, EPSG:32633, compressione DEFLATE | Standard, ispezionabile con QGIS |
| Vettoriali | GeoJSON (EPSG:32633 per il lavoro; EPSG:4326 per gli export ODbL, come richiesto dalla specifica GeoJSON) | Leggibile, diff-abile, apribile in QGIS |
| Mesh | GLB (glTF binario), coordinate di scena, metri, Y-up; terreno float32 non compresso (8–16 KB per zona), edifici e strade quantizzati al cm e compressi con meshopt (edifici 30–82 KB, strade 18–35 KB per zona, [ADR-0014](adr/0014-compressione-dei-glb-del-mondo.md)) | Formato finale per il browser ([ADR-0011](adr/0011-output-della-pipeline.md)) |
| Manifest | `public/world/manifest.json`, validato con `schemas/world-manifest.schema.json` prima di essere scritto | Contratto con il sito |

Consiglio pratico: installare **QGIS** per ispezionare visivamente i file intermedi; molti problemi (poligoni rovinati, sfasamenti di proiezione) si vedono subito su una mappa.

## Terreno: dettagli

1. Riproiezione del DEM da EPSG:32632 (TINITALY) a EPSG:32633 con **campionamento bilineare puntuale** (M2.3.1, `terrain/raster.py`):
   - ogni nodo della griglia di lavoro viene convertito nel sistema del DEM con pyproj, e la quota è interpolata tra i quattro pixel che lo circondano;
   - non si usa il *warp* di GDAL: tra i due fusi la scala cambia di circa lo 0,7%, e il suo bilineare in quel caso media su un'area, sbagliando fino a 2-3 cm su un piano inclinato noto; il campionamento puntuale è esatto entro l'arrotondamento dei float32.
2. Ritaglio sulla bounding box della zona più un anello di nodi:
   - la griglia ha passo 10 m (quello del DEM) e nodi su multipli esatti di 10 m, come i confini delle zone, quindi due zone adiacenti hanno gli stessi nodi sul lato in comune;
   - l'anello in più serve a calcolare le normali dei bordi con i vicini veri;
   - output in `pipeline/data/work/terrain/<zona>.tif` (`palazzolo-pipeline prepare`): GeoTIFF Float32, DEFLATE, byte identici a ogni esecuzione.
3. Triangolazione adattiva (M2.3.2, `terrain/mesh.py`, [ADR-0010](adr/0010-mesh-del-terreno.md)):
   - inserimento greedy su Delaunay (scipy): si parte da tutti i nodi del bordo della zona e si aggiunge, per ogni triangolo, il nodo del raster più lontano dalla superficie, finché nessun nodo supera la soglia;
   - soglia 0,25 m nelle zone dei luoghi; il terreno di contorno (fuori dalle zone, più avanti) potrà usare soglie più alte, es. 2 m;
   - tutti i nodi del bordo restano vertici: zone adiacenti hanno gli stessi spigoli sul lato comune e non si aprono fessure;
   - sulle zone reali: 166–488 triangoli per zona, contro 576–1440 della griglia regolare.
4. **Gonne** (*skirts*): una striscia di triangoli verticali profonda 2 m sul bordo di ogni zona. Copre eventuali fessure residue (arrotondamenti oggi, livelli di dettaglio diversi domani).
5. Conversione in coordinate di scena (sottrazione dell'origine, mappatura assi di ADR-0003) e normali calcolate dalla pendenza del raster, con l'anello di nodi oltre il confine (M2.3.2).
6. Export (M2.3.3, `palazzolo-pipeline build`, [ADR-0011](adr/0011-output-della-pipeline.md)):
   - un GLB per zona in `public/world/terrain/<zona>.glb` con materiale opaco color terra; le `extras` della mesh dicono quanti vertici e triangoli sono superficie, prima delle gonne;
   - il manifest del mondo `public/world/manifest.json`;
   - due esecuzioni danno gli stessi byte; oggi in totale circa 32 KB per le tre zone.

**Limite noto**: un DEM a 10 m non rappresenta gradini, marciapiedi e scalinate (es. le scalinate delle chiese). Questi elementi vanno modellati negli asset dei monumenti o con piccoli interventi locali sul terreno (fase M5 o prodotto). Il DTM SITR a 2 m migliora molto la situazione nelle piazze.

## Edifici: dettagli

- Fonte: elementi OSM `building=*` (way e relation multipoligono), con cortili interni.
- Altezza (in ordine di priorità, `buildings.py`, M3.2.2): `height` (accetta `12`, `12.5`, `12,5`, `12 m`; al massimo 80 m) → `building:levels × 3,3 m` (+ `roof:levels`; al massimo 25 piani) → default per tipo di edificio (`church` 15 m, `cathedral`/`basilica` 20 m, `chapel` 8 m, `ruins`/`roof` 4 m, `garage`/`hut`/`kiosk`/`greenhouse` 3 m, `shed` 2,5 m; tutti gli altri 2 piani, 6,6 m). Un valore illeggibile o fuori dai limiti passa alla regola successiva. La **fonte** dell'altezza usata (`height`, `building:levels`, `default:<tipo>`, `default`) viene registrata per ogni edificio, nel GeoJSON ODbL (`height_m`, `height_source`).
  - **Limite dei dati**: nello snapshot del 2026-12-01 solo 1 edificio su 1368 ha i piani e nessuno ha `height`. 1341 usano il default di 2 piani, 26 quello del loro tipo (13 ruderi, 10 chiese, 3 tettoie). Le altezze sono quindi stime: i luoghi principali avranno modelli propri (M5), e altezze migliori potranno venire dallo studio o da un rilievo, registrandone la fonte.
- Impronte valide (`buildings.py`, M3.2.1), in metri UTM 33N:
  1. nodi ripetuti tolti;
  2. poligoni invalidi riparati con `make_valid` di GEOS (metodo `structure`: un "papillon" diventa due triangoli, un cortile resta un buco);
  3. semplificazione a 10 cm che conserva la topologia;
  4. parti e cortili sotto i 2 m² scartati;
  5. bordo esterno antiorario, cortili orari.

  Il risultato si verifica valido; gli edifici riparati e quelli scartati vengono elencati dal comando. Snapshot del 2026-12-01: 1368 impronte tutte valide, nessuna riparata o scartata; i 3 multipoligoni hanno un solo bordo esterno e diventano poligoni con cortile.
- Estrusione LoD1 (`extrusion.py`, M3.3.1, [ADR-0013](adr/0013-estrusione-degli-edifici.md)):
  - il suolo si campiona sul raster di lavoro della zona (bilineare) nei vertici dell'impronta e nei nodi del raster che cadono dentro;
  - **base** = quota minima − 1,5 m: una fondazione invisibile, così sui pendii nessun edificio resta sospeso, nemmeno dove la mesh del terreno passa fino a 0,25 m sotto il raster;
  - **tetto** = quota minima + altezza, ma almeno 2,5 m sopra la quota massima: su un pendio forte una casa bassa non sparisce nel terreno a monte;
  - tetto e fondo triangolati con il Delaunay vincolato di GEOS (cortili compresi), pareti con un quadrilatero per lato, vertici propri per faccia (spigoli netti); il solido è chiuso, con i triangoli antiorari visti da fuori.
- Layer della zona (`building_layer.py`, `palazzolo-pipeline build`, M3.3):
  - parte dal GeoJSON ODbL (`output/odbl/buildings.geojson`, va rigenerato con `extract-osm` se cambia lo snapshot): ciò che si pubblica sotto ODbL è ciò che va in scena;
  - un edificio appartiene alla zona che contiene il suo baricentro (rettangolo semiaperto `[min, max)`, perché zone adiacenti condividono un lato): resta intero, in una zona sola;
  - un GLB per zona in `public/world/buildings/<zona>.glb`, una mesh e un materiale (pietra chiara #D6CBB3): una draw call per zona;
  - ogni vertice ha l'attributo `_BUILDING_ID` (M3.3.2), l'indice dell'edificio nell'elenco `buildingIds` (id OSM) delle `extras` della mesh; il `GLTFLoader` di Three.js lo legge come `_building_id` e mette l'elenco in `userData`;
  - il layer `buildings` del manifest è facoltativo (una zona senza edifici non ha il file); la scatola della zona contiene anche gli edifici; la fonte OSM compare tra le `sources`;
  - gli edifici sostituiti da un monumento dei luoghi (`monument.osm` in `content/places/*/place.json`, convalidati con `schemas/place.schema.json`) restano fuori: al loro posto il motore mette il segnaposto (M4.3, [ADR-0018](adr/0018-segnaposto-procedurali-dei-monumenti.md)). Un riferimento che non trova l'edificio nel GeoJSON ferma la build; `--places-dir` indica un'altra cartella di luoghi;
  - snapshot del 2026-12-01: 68 + 132 + 44 = 244 edifici, 8900 triangoli; senza le due chiese dei luoghi (M4.3) 67 + 132 + 43 = 242 edifici, 8736 triangoli.
- Ottimizzazione (M3.4, [ADR-0014](adr/0014-compressione-dei-glb-del-mondo.md)):
  - posizioni quantizzate a uint16 con passo di 1 cm (errore massimo 5 mm) e scala sul nodo, normali int8, con `KHR_mesh_quantization`: le scelte con perdita stanno nello scrittore Python (`gltf.py`), coperte da pytest;
  - poi la compressione meshopt **senza perdita** (`EXT_meshopt_compression`): `build` passa ogni GLB a `scripts/compress-glb.ts` (glTF Transform + encoder ufficiale di meshoptimizer, le stesse librerie del modello di prova) e calcola l'impronta sul file compresso;
  - per questo `build` richiede Node (`nvm use`) e le dipendenze npm (`npm ci`);
  - risultato: da 655 a 159 KiB per le tre zone; la scatola della zona usa le posizioni ricostruite dagli interi;
  - il terreno resta float32 non compresso: i vertici sul bordo comune a due zone devono coincidere esattamente (ADR-0010).
- Gli edifici che saranno sostituiti da monumenti (es. le chiese dei luoghi) vengono **esclusi** in base al loro `osm_id` elencato nei contenuti, per non sovrapporre volume OSM e modello.
- Tetti: piani nel prototipo M3; a falde semplici per impronte quasi rettangolari in M5.
- Unione per zona e per materiale: oggi un solo materiale per tutti, una draw call per zona; materiali per tipo di edificio solo se la revisione visiva della scena (M3.6) li chiederà, perché ognuno costa una draw call in più (ADR-0014).

## Strade: dettagli

Implementazione in `roads.py` (M3.5, [ADR-0015](adr/0015-strade-drappeggiate.md)), a partire dal GeoJSON ODbL (`output/odbl/roads.geojson`).

- **Generi e larghezze** (in ordine di priorità):
  - carreggiata: `secondary` 7 m, `tertiary` 6, `residential`/`unclassified` 5, `living_street` 4,5, `service` 3,5;
  - pedonale: `pedestrian` 5, `steps` 2,5, `footway`/`cycleway` 2;
  - sentiero: `track` 3, `path` 1,5.

  Un `width` OSM plausibile (0,5-30 m) vince. Gallerie e ponti esclusi; `tunnel=building_passage` resta; le aree pedonali (`area=yes`) restano superfici.
- **Nastri.** Buffer di metà larghezza per lato con estremità e curve arrotondate, unione per genere, sottrazione dei generi più importanti: nessuna superficie ne copre un'altra (niente z-fighting tra strade).
- **Drappeggio esatto.**
  - Ritaglio sui triangoli di superficie della **mesh** del terreno, non del raster; ogni pezzo sta nel piano del suo triangolo, alzato di 0,2 m.
  - Normali interpolate da quelle del terreno.
  - Strada e terreno non si incrociano mai, nemmeno sui crinali e sui confini tra zone.
- **GLB.**
  - `public/world/roads/<zona>.glb`: una mesh con il colore del genere per vertice (`COLOR_0`) e un solo materiale, quindi una draw call per zona.
  - Posizioni al centimetro e meshopt come gli edifici.
- **Snapshot del 2026-12-01.**
  - 772 strade disegnabili su 777. Per zona: 58 + 92 + 59 strade, 991 + 1832 + 917 triangoli, 18 + 34 + 19 KB.
  - **Limite**: le piazze come aree OSM (`place=square`, `area:highway`) non sono nello snapshot, che estrae solo le linee `highway`: Piazza del Popolo appare come terreno. Da valutare alla revisione visiva di M3.6, con una query Overpass estesa e un nuovo snapshot.

## Area di interesse e zone

Definite in `content/world.json` (M2.2.1), in metri UTM 33N. Le zone sono i riquadri OSM dei luoghi, allargati di 40 m e arrotondati a 10 m:

| Zona | Est (m) | Nord (m) | Fonte OSM |
|---|---|---|---|
| `piazza-del-popolo` | 491 380 – 491 590 | 4 101 590 – 4 101 810 | `way/295517051` (piazza), `way/1060285144` (Basilica di San Sebastiano) |
| `corso-vittorio-emanuele` | 490 930 – 491 380 | 4 101 600 – 4 101 760 | `way/295578451`, `way/837942637`; tagliato a Est dove inizia Piazza del Popolo |
| `piazza-san-paolo` | 491 260 – 491 440 | 4 101 970 – 4 102 130 | `way/295392399` (piazza), `way/302410132` (Basilica di San Paolo Apostolo) |

L'**area di interesse** (Est 490 430 – 492 090, Nord 4 101 090 – 4 102 630, circa 1,7 × 1,5 km) è l'unione delle zone con 500 m di margine. Il margine serve a dare un orizzonte credibile intorno ai luoghi: DEM e OSM si scaricano e si ritagliano su quest'area.

**DEM**: un solo riquadro TINITALY 1.1 basta: `w41010` (UTM fuso 32N, Est 999 950 – 1 050 050, Nord 4 099 950 – 4 150 050, 5010 × 5010 celle da 10 m, Float32, nodata −9999; 87 MB compressi). Il nome del riquadro indica l'angolo Sud-Ovest in decine di km, ricavato dai tag GeoTIFF del file. `fetch` controlla prima di scaricare che le fonti coprano l'area di interesse, con una griglia di 21 × 21 punti riproiettati.

**DTM SITR a 2 m (M2.2.3, rimandato)**: nessuna fonte consultata conferma una licenza CC BY 4.0. L'unica licenza trovata sul sito del SITR riguarda i dati tematici in formato shapefile: la proprietà resta alla Regione, che può modificarne le condizioni a sua discrezione. **Decisione del proprietario (2026-12-05)**: il prototipo usa solo TINITALY. Il SITR si rivaluta se il terreno a 10 m risulta troppo grezzo nelle piazze o se arriva una licenza chiara.

Osservazione dai dati OSM, da verificare con lo studio: il Corso Vittorio Emanuele parte da Piazza del Popolo verso **Ovest** e non arriva a Piazza San Paolo, che sta circa 300 m più a Nord (tra il Corso e la piazza restano circa 210 m senza zona). Il collegamento tra i due luoghi (M4.5.3) andrà definito su un percorso reale.

## Licenze e attribuzioni

Registro unico (fonte di verità), da cui verrà generata la pagina dei crediti (M6.5):

| Fonte | Licenza | Attribuzione richiesta | Uso nel progetto | Stato |
|---|---|---|---|---|
| OpenStreetMap | ODbL 1.0 | "© OpenStreetMap contributors", con link a <https://www.openstreetmap.org/copyright>, visibile senza interazione | Origine della scena (un solo punto, `content/world.json`); poi edifici, strade, arredi | In uso (M2.1); snapshot di edifici e strade al 2026-12-01 scaricato (M3.1.1, sha256 in `pipeline/data/manifest.lock.json`); GeoJSON derivati pubblicati sotto ODbL in `pipeline/output/odbl/` (M3.1.2); attribuzione sempre visibile sopra la scena della pagina Esplora (M3.6.2) |
| TINITALY 1.1 (INGV) | CC BY 4.0 | Tarquini S., Isola I., Favalli M., Battistini A., Dotta G. (2023). TINITALY, a digital elevation model of Italy with a 10 meters cell size (Version 1.1). INGV. <https://doi.org/10.13127/tinitaly/1.1> | Terreno | Scaricato (M2.2.2): riquadro `w41010` (sha256 in `pipeline/data/manifest.lock.json`); nome e DOI nell'attribuzione della pagina Esplora (M3.6.2), citazione completa nella pagina dei crediti (M6.5) |
| DTM SITR Regione Siciliana (ATA 2012-13) | **Da verificare** (presumibilmente CC BY 4.0) | Da definire sul metadato | Terreno di dettaglio | Non usato: licenza non confermata, rimandato (M2.2.3, decisione del 2026-12-05) |
| Copernicus DEM GLO-30 | Licenza Copernicus WorldDEM-30 | "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved" (testo esatto da verificare sulla licenza al momento dell'uso) | Solo riserva | Non usato |
| Basis Universal transcoder (Binomial, via Three.js) | Apache-2.0 | Avviso di licenza nella pagina crediti | Decoder delle texture KTX2 servito con il sito (`basis_transcoder.wasm`, worker generato) | In uso (M1.6) |
| meshoptimizer decoder (Arseny Kapoulkine, via Three.js) | MIT | Avviso di licenza nella pagina crediti | Decoder delle geometrie meshopt incluso nel JavaScript del motore | In uso (M1.6) |
| KTX-Software (Khronos Group) | Apache-2.0 | Nessuna nel sito (strumento di sviluppo, non distribuito) | Encoder KTX2 in Docker (`tools/ktx/`) | In uso (M1.6) |
| pyproj + PROJ (inclusa nel wheel) | MIT | Nessuna nel sito (strumento della pipeline, non distribuito) | Conversione WGS84 → UTM 33N in `pipeline/palazzolo_pipeline/geo.py` | In uso (M2.1) |
| hypothesis | MPL-2.0 | Nessuna (solo test, non distribuito) | Test di proprietà della pipeline | In uso (M2.1) |
| certifi | MPL-2.0 | Nessuna (strumento della pipeline, non distribuito) | Certificati per verificare il TLS dei download | In uso (M2.2.2) |
| rasterio (con GDAL incluso nel wheel) | BSD-3-Clause (GDAL: MIT) | Nessuna (strumento della pipeline, non distribuito) | Lettura e scrittura dei GeoTIFF | In uso (M2.3.1) |
| numpy | BSD-3-Clause | Nessuna (strumento della pipeline, non distribuito) | Calcoli sulle griglie di quote | In uso (M2.3.1) |
| scipy (con Qhull incluso) | BSD-3-Clause (Qhull: licenza Qhull, permissiva) | Nessuna (strumento della pipeline, non distribuito) | Triangolazione di Delaunay per la TIN del terreno | In uso (M2.3.2) |
| scipy-stubs (solo sviluppo, con optype) | BSD-3-Clause | Nessuna (solo controllo dei tipi) | Tipi di scipy per mypy | In uso (M2.3.2) |
| shapely (con GEOS incluso nel wheel) | BSD-3-Clause (GEOS: LGPL-2.1, collegata dinamicamente) | Nessuna (strumento della pipeline, non distribuito) | Validità e riparazione delle impronte degli edifici, semplificazione, aree | In uso (M3.2.1) |
| types-shapely (solo sviluppo) | Apache-2.0 | Nessuna (solo controllo dei tipi) | Tipi di shapely per mypy | In uso (M3.2.1) |
| jsonschema | MIT | Nessuna nel sito (strumento della pipeline, non distribuito) | Validazione di `content/world.json` con lo schema esportato da Zod | In uso (M2.2.1) |
| yaml (Eemeli Aro) | ISC | Nessuna (strumento di sviluppo, non distribuito) | Frontmatter dei testi e righe degli errori in `npm run content:check` (M4.1, ADR-0017) | In uso (M4.1) |
| gltfpack (meshoptimizer, Arseny Kapoulkine) | MIT | Nessuna (strumento di sviluppo, non distribuito) | Unione, pulizia e quantizzazione dei modelli in `npm run assets:build` (M4.4.3, ADR-0019) | In uso (M4.4) |
| glTF-Validator (Khronos Group) | Apache-2.0 | Nessuna (strumento di sviluppo, non distribuito) | Validazione dei modelli in `npm run assets:build` (M4.4.3, ADR-0019) | In uso (M4.4) |

**ODbL e share-alike.** Le nostre geometrie degli edifici sono costruite direttamente da dati OSM: potrebbero essere considerate un *Derivative Database*. Per essere conformi in ogni interpretazione:

- pubblichiamo i GeoJSON derivati in `pipeline/output/odbl/` sotto **ODbL 1.0**, con un file `LICENSE` e l'attribuzione;
- il resto del progetto (codice, modelli Blender originali, testi) mantiene la propria licenza: i *Produced Work* (la scena renderizzata) possono avere licenza diversa, purché con attribuzione.

**Dati da non usare** senza verifica: Google/Apple Maps e Street View (vietato derivarne geometrie), ortofoto con licenze non aperte, modelli 3D di altri senza licenza esplicita.

## Test della pipeline

Elencati in [testing.md](testing.md#pipeline-python). In sintesi: fixture sintetiche piccole (DEM a piano inclinato noto, estratto OSM di 3–4 edifici con casi limite), test di proprietà sulle proiezioni, test di determinismo, validazione dello schema del manifest.
