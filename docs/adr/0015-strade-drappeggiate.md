# ADR-0015: Strade: nastri per genere senza sovrapposizioni, ritagliati sui triangoli del terreno

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza nuova, nessun servizio)
- **Collegati:** [roadmap M3.5](../roadmap.md), [data-pipeline: strade](../data-pipeline.md#strade-dettagli), [ADR-0010](0010-mesh-del-terreno.md), [ADR-0013](0013-estrusione-degli-edifici.md), [ADR-0014](0014-compressione-dei-glb-del-mondo.md)

## Contesto

Il GeoJSON ODbL di M3.1 contiene 777 strade OSM come linee: 10 tipi `highway`, con 11 gallerie e 3 ponti. La roadmap (M3.5) chiede "nastri per tipo di strada drappeggiati sul terreno, senza z-fighting".

Due superfici quasi coincidenti, la strada e il terreno sotto, sono il caso classico di z-fighting: il depth buffer non sa quale sia davanti e l'immagine sfarfalla (glossario: "Depth buffer e z-fighting"). Il problema ha tre fonti:

- **la strada attraversa il terreno.** La mesh del terreno è una TIN che si scosta dal raster fino a 0,25 m (ADR-0010). Una strada campionata sul raster, o solo nei suoi vertici, scende sotto i crinali dei triangoli;
- **due strade sovrapposte alla stessa quota.** Succede agli incroci e dove un marciapiede corre dentro una carreggiata;
- **precisione del depth buffer.** Con il piano near a 0,5 m e 24 bit, la separazione minima distinguibile cresce con il quadrato della distanza: circa 0,03 m a 500 m, 0,12 m a 1 km.

Restavano da decidere la forma dei nastri, il drappeggio, il distacco dal terreno e il numero di draw call.

## Opzioni considerate

**Drappeggio**

1. **Vertici del nastro campionati sul raster, nastro infittito ogni 1-2 m, distacco abbondante.**
   - Contro: tra un campione e l'altro la strada taglia comunque i crinali della TIN, e servirebbe un distacco grande e visibile.
2. **Quota dal raster nello shader** (displacement nel motore).
   - Contro: logica del terreno duplicata nel motore, e lo stesso problema dei crinali.
3. **Ritaglio dei nastri sui triangoli della mesh del terreno** (scelta). Ogni pezzo sta nel piano del triangolo sotto di lui, alzato di un distacco costante.
   - Pro: strada e terreno sono paralleli ovunque e non si incrociano mai. Sui lati comuni a due triangoli, o a due zone che condividono i nodi di bordo, la quota coincide.
   - Contro: più triangoli che un nastro semplice (900-1800 per zona, ben dentro il budget di 30 000).

**Sovrapposizioni**

1. **Quote diverse per genere** (pedonale 1 cm sopra la carreggiata…).
   - Contro: separazioni di centimetri, invisibili al depth buffer a centinaia di metri.
2. **Unione per genere e sottrazione dei generi più importanti** (scelta).
   - Pro: nessuna superficie ne copre un'altra, quindi nessun conflitto a nessuna distanza.

**Draw call e colori**

1. **Una primitiva e un materiale per genere.**
   - Contro: fino a 3 draw call per zona.
2. **Una mesh con il colore per vertice** (`COLOR_0`) e un solo materiale bianco (scelta).
   - Pro: una draw call per zona; GLTFLoader accende da solo i colori per vertice del materiale.

## Decisione

- **Generi e larghezze** (`roads.py`, `ROAD_KINDS`, in ordine di priorità):
  - **carreggiata**: `secondary` 7 m, `tertiary` 6, `residential`/`unclassified` 5, `living_street` 4,5, `service` 3,5; basolato scuro #6B6560;
  - **pedonale**: `pedestrian` 5, `steps` 2,5, `footway`/`cycleway` 2; lastricato chiaro #B3A894;
  - **sentiero**: `track` 3, `path` 1,5; terra #9C8A6E.

  Un `width` OSM tra 0,5 e 30 m vince sulla larghezza tipica. Gallerie (`tunnel=yes|culvert`) e ponti restano esclusi: drappeggiati sul terreno mentirebbero. `tunnel=building_passage` resta, perché è al suolo. Un'area pedonale (`area=yes` su linea chiusa) resta superficie.
- **Nastri.**
  - Ogni linea diventa un buffer di metà larghezza per lato, con estremità e curve arrotondate (4 segmenti per quarto di cerchio): gli incroci si saldano.
  - I nastri si uniscono per genere; da ogni genere si toglie l'area dei precedenti.
- **Drappeggio.**
  - Intersezione con ogni triangolo di superficie del terreno, con indice spaziale STRtree; triangolazione dei pezzi con il Delaunay vincolato di GEOS.
  - Quota dal piano del triangolo (pesi baricentrici) più **0,2 m**: a 1 km dalla camera il depth buffer distingue circa 0,12 m.
  - Normali interpolate da quelle del terreno, così strada e terreno ricevono la stessa luce.
  - Le gonne del terreno sono escluse.
- **GLB.**
  - `roads/<zona>.glb` con una mesh, `COLOR_0` RGBA a 8 bit e un materiale bianco.
  - Posizioni al centimetro e compressione meshopt come per gli edifici (ADR-0014).
  - Layer `roads` facoltativo nel manifest.
- **Zone.** Si considerano le strade che possono toccare la zona (riquadro allargato della larghezza massima); il ritaglio sul terreno della zona fa il resto. Una strada che attraversa un confine è tagliata esattamente sul lato comune.

## Conseguenze

- **Peso.** Snapshot del 2026-12-01: 58 + 92 + 59 strade, 991 + 1832 + 917 triangoli, 70 KiB compressi in tutto. Ogni zona ha ora 3 draw call su 10.
- **Seconda difesa.** In M3.6 il materiale delle strade userà anche il `polygonOffset` di WebGL, contro lo z-fighting alle distanze estreme e sui pendii visti di taglio.
- **Limiti noti.**
  - Le **piazze** come aree OSM (`place=square`, `area:highway`) non sono nello snapshot di M3.1, che contiene solo le linee `highway`: Piazza del Popolo appare oggi come terreno. Si valuterà alla revisione visiva di M3.6, estendendo la query Overpass con un nuovo snapshot.
  - Ponti e gallerie mancano; i marciapiedi non sono separati dalla carreggiata.
  - Le strade fuori dalle zone non si vedono.
- **Test.**
  - pytest su una piramide (crinali veri): ogni vertice e ogni baricentro sono a +0,2 m dalla mesh del terreno, ricalcolati in modo indipendente; area drappeggiata = area delle superfici; triangoli antiorari visti dall'alto; normali del terreno; generi senza sovrapposizioni.
  - Vitest: il loader del motore legge `color` e accende `vertexColors`.
  - Il test visivo arriva con il layer nel motore (M3.6).
