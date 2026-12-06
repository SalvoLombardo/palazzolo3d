# ADR-0010: Mesh del terreno: TIN propria su Delaunay di scipy, con tutti i nodi di bordo

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: dipendenza solo della pipeline, licenza BSD, nessun servizio)
- **Collegati:** [roadmap M2.3.2](../roadmap.md), [data-pipeline](../data-pipeline.md#terreno-dettagli), [ADR-0003](0003-sistema-di-coordinate.md), [glossario: TIN](../glossary-3d.md#tin), [glossario: Gonne](../glossary-3d.md#gonne-skirts)

## Contesto

M2.3.2 chiede, per ogni zona, una mesh del terreno adattiva:

- l'errore verticale massimo rispetto al raster di lavoro deve restare sotto una soglia (0,25 m nelle piazze);
- due zone adiacenti non devono mostrare fessure;
- sul bordo ci vogliono le "gonne".

Il raster di lavoro (M2.3.1) ha nodi su multipli esatti di 10 m e un anello di nodi oltre il confine. Le zone confinano davvero: Piazza del Popolo e Corso Vittorio Emanuele hanno in comune il lato Est = 491 380.

La documentazione della pipeline indicava **pydelatin** "o equivalente". pydelatin è la versione Python di *delatin*, l'inserimento greedy di Garland e Heckbert:

- parte dai quattro angoli della griglia;
- aggiunge un punto alla volta, sempre dove l'errore è più alto.

Non permette di imporre vertici. I nodi del bordo restano quindi solo dove servono a quella zona, e la zona vicina ne sceglie altri: sul lato in comune nascono fessure a T. Le gonne le coprirebbero alla vista, ma resterebbero un difetto geometrico e una cucitura nella luce.

## Opzioni considerate

1. **pydelatin** (MIT, estensione C++).
   - Pro: veloce, collaudato.
   - Contro: niente vertici imposti, quindi bordi diversi tra zone vicine; algoritmo dentro un'estensione compilata, poco leggibile per chi studia il codice.
2. **Griglia regolare** (due triangoli per cella).
   - Pro: nessuna dipendenza; bordi identici per costruzione.
   - Contro: non è adattiva; su una piazza piatta usa da 2 a 6 volte i triangoli necessari.
3. **TIN propria** con inserimento greedy, triangolazione di Delaunay calcolata da **scipy** (Qhull):
   - si parte da **tutti** i nodi del bordo della zona;
   - a ogni passo si aggiunge il nodo peggiore di ciascun triangolo sopra soglia;
   - ci si ferma quando nessun nodo del raster supera la soglia.
   - Pro: bordi identici tra zone vicine; l'algoritmo è una cinquantina di righe leggibili; scipy è la libreria scientifica di riferimento in Python.
   - Contro: una dipendenza di circa 70 MB installata, solo nella pipeline; il triangolatore si ricalcola da capo a ogni passo, che con poche migliaia di nodi per zona richiede millisecondi.

## Decisione

Opzione 3. Inoltre:

- **coordinate di griglia intere** per la triangolazione: i calcoli di Qhull sono esatti e i nodi allineati sul bordo non si perdono;
- **normali dal raster** (differenze centrali, con l'anello oltre il confine) e non dai triangoli: un vertice di bordo ha la stessa normale in tutte le zone che lo condividono;
- **gonne profonde 2 m** con la stessa normale del vertice da cui scendono;
- soglia predefinita **0,25 m**. Sulle zone reali costa 166–488 triangoli per zona, contro 576–1440 della griglia regolare.

## Conseguenze

- Positive:
  - i test verificano byte per byte che due zone adiacenti hanno gli stessi spigoli e le stesse normali sul lato comune;
  - l'errore è controllato in ogni nodo con un calcolo indipendente da scipy;
  - l'output è deterministico: lo stesso input dà la stessa mesh.
- Negative / costi accettati:
  - i nodi di bordo sono la maggioranza dei vertici (86 su 127 in Piazza del Popolo): la semplificazione agisce solo all'interno;
  - l'errore è misurato nei nodi del raster e non tra un nodo e l'altro, dove il DEM stesso è un'interpolazione;
  - scipy (BSD-3) e, solo per i tipi in sviluppo, scipy-stubs (BSD-3) entrano nel registro delle licenze.
- Cosa ci farebbe rivedere la decisione:
  - zone molto più grandi, oltre 100 000 nodi, dove ricalcolare la triangolazione a ogni passo diventa lento: si passerebbe a una triangolazione incrementale;
  - un livello di dettaglio (LOD) per il terreno lontano, dove i bordi tra livelli diversi non coincidono più: lì le gonne diventano necessarie e non solo prudenza.
