# ADR-0013: Edifici LoD1: estrusione con fondazione e una mesh per zona con l'indice dell'edificio per vertice

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza nuova, nessun servizio)
- **Collegati:** [roadmap M3.3](../roadmap.md), [data-pipeline: edifici](../data-pipeline.md#edifici-dettagli), [ADR-0003](0003-sistema-di-coordinate.md), [ADR-0010](0010-mesh-del-terreno.md), [ADR-0011](0011-output-della-pipeline.md), [ADR-0012](0012-streaming-delle-zone.md)

## Contesto

Con M3.2 ogni edificio OSM ha un'impronta valida in metri e un'altezza con la sua fonte, pubblicate nel GeoJSON ODbL. M3.3 deve trasformarle in geometria per il browser:

- solidi **LoD1** (impronta alzata, tetto piano), posati sul terreno;
- **nessun edificio sospeso** (criterio della roadmap);
- un **id dell'edificio leggibile in scena**, per la selezione e l'evidenziazione future.

Palazzolo è in pendio: sotto una casa il suolo può salire di diversi metri, e la mesh del terreno si scosta dal raster fino a 0,25 m (ADR-0010). Le altezze sono quasi tutte stime (2 piani, 6,6 m).

Restavano da decidere:

- base e tetto di un edificio su un pendio;
- come triangolare tetto e fondo, con i cortili;
- quanti oggetti (e draw call) per zona, e come conservare l'identità del singolo edificio;
- a quale zona appartiene un edificio che sta a cavallo di un confine.

## Opzioni considerate

**Base**

1. **Base che segue il suolo** (il fondo di ogni parete alla quota del terreno sotto i suoi vertici).
   - Pro: nessuna geometria sotto terra.
   - Contro: fondo non piano, più difficile da chiudere; tra un vertice e l'altro la parete può comunque staccarsi dal terreno; nessun guadagno visibile.
2. **Base alla quota media.**
   - Contro: sul lato a valle l'edificio resta sospeso.
3. **Base alla quota minima meno una fondazione di 1,5 m** (scelta).
   - Pro: piano, semplice, mai sospeso; la fondazione assorbe lo scarto tra raster e mesh del terreno.
   - Contro: ci sono triangoli sotto terra; il depth buffer li nasconde, e costano poco.

La quota minima si cerca nei vertici dell'impronta **e** nei nodi del raster che cadono dentro: un avvallamento all'interno di un grande edificio altrimenti sfuggirebbe.

**Tetto**

1. **Quota minima + altezza.**
   - Contro: su un pendio forte una casa bassa sparisce nel terreno a monte.
2. **Quota massima + altezza.**
   - Contro: sopravvaluta sistematicamente le case in pendio.
3. **`max(minima + altezza, massima + 2,5 m)`** (scelta).
   - Pro: altezza giusta in piano; almeno 2,5 m fuori terra a monte, dove una casa vera ha di solito un piano in meno.

**Triangolazione di tetto e fondo**

1. Libreria dedicata (earcut, `triangle`).
   - Contro: una dipendenza in più per una funzione che GEOS ha già.
2. **Delaunay vincolato di GEOS** (`shapely.constrained_delaunay_triangles`, scelta).
   - Pro: già disponibile con shapely (M3.2); gestisce i cortili; i lati dell'impronta restano lati dei triangoli.

**Oggetti per zona**

1. **Una mesh per edificio.**
   - Contro: 244 draw call per tre zone: il problema N+1 delle query, sulla GPU (glossario: "Draw call").
2. **Una `BatchedMesh` costruita nel motore.**
   - Pro: ogni edificio resta indirizzabile.
   - Contro: geometrie separate nel file e lavoro all'avvio. Si potrà fare più avanti, perché i dati permettono di ricostruire i singoli edifici.
3. **Una mesh per zona con l'indice dell'edificio come attributo per vertice** (scelta).
   - Pro: una draw call per zona.
   - L'attributo glTF è `_BUILDING_ID` (float32: esatto per gli interi fino a 2²⁴). Il nome inizia con `_` come chiede la specifica per gli attributi dell'applicazione.
   - Le `extras` della mesh contengono `buildingIds`, gli id OSM nello stesso ordine: dal triangolo colpito da un raggio si risale all'edificio OSM.

**Zona di appartenenza**

1. **Ritagliare gli edifici sui confini.**
   - Contro: pareti finte sul confine e un edificio spezzato in due file.
2. **Zona che contiene il baricentro**, con rettangolo semiaperto `[min, max)` (scelta).
   - Pro: ogni edificio intero, in una zona sola, anche quando il baricentro cade sul lato comune di due zone adiacenti (la piazza inizia dove finisce il Corso).

## Decisione

- **Partenza.** `palazzolo-pipeline build` legge il GeoJSON ODbL (`pipeline/output/odbl/buildings.geojson`): ciò che si pubblica sotto ODbL è esattamente ciò che va in scena.
- **Estrusione** (`extrusion.py`):
  - suolo campionato con interpolazione bilineare sul raster di lavoro della zona;
  - base = minimo − 1,5 m; tetto = `max(minimo + altezza, massimo + 2,5 m)`;
  - tetto e fondo con il Delaunay vincolato di GEOS; pareti con un quadrilatero per lato;
  - vertici propri per faccia, quindi spigoli netti;
  - solido chiuso, triangoli antiorari visti da fuori.
- **Layer della zona** (`building_layer.py`):
  - un GLB per zona in `public/world/buildings/<zona>.glb`: una mesh, un materiale (pietra chiara);
  - per ogni vertice `_BUILDING_ID`; nelle `extras` gli id OSM `buildingIds`.
- **Manifest.**
  - Il layer `buildings` è facoltativo in `WorldManifestSchema` (Zod, JSON Schema esportato, Python): una zona senza edifici non ha il file.
  - La scatola della zona contiene terreno **ed** edifici, perché lo streaming (ADR-0012) misura fino a lì.
  - La fonte OSM (ODbL) compare tra le `sources`.
- **Assegnazione.** Un edificio va nella zona che contiene il suo baricentro, con il rettangolo semiaperto.

## Conseguenze

- **Peso.** Snapshot del 2026-12-01: 244 edifici in tre zone, 8900 triangoli, 655 KiB di GLB non compressi, contro 32 KiB di terreno. È entro il budget (3 MiB per zona). La compressione meshopt arriva in M3.4.
- **Scatole delle zone.** Si allargano fino a circa 25 m dove gli edifici sporgono oltre il confine. Per "dove sta un luogo" si usa il rettangolo di `content/world.json`, non la scatola del manifest.
- **Scena.** Gli edifici non sono ancora visibili: il layer entra nel motore in M3.6. Le regressioni visive restano invariate.
- **Altezze.** Restano stime (data-pipeline, "Limite dei dati"); la regola dei 2,5 m a monte può alzarle ancora sui pendii forti.
- **Lavoro rimandato.**
  - L'esclusione degli edifici che saranno sostituiti da un monumento (per `osm_id` elencato nei contenuti) arriverà con i monumenti.
  - I tetti a falde arrivano in M5.
- **Test.**
  - pytest: quote su piani inclinati noti, solido chiuso e orientato, volume = area × altezza, normali verso l'esterno, GLB riletto con un lettore indipendente, assegnazione alle zone.
  - Vitest: il `GLTFLoader` del motore legge `_building_id` e `userData.buildingIds`.
