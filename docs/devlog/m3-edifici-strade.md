# M3 — Edifici e strade da OSM (v0.4.0, 2026-12-06)

## In sintesi

La scena non è più solo terreno: sulle tre zone ci sono gli **edifici** e le **strade** del centro storico, ricavati da OpenStreetMap. Il percorso, tutto riproducibile, va dal dato grezzo al browser:

1. uno snapshot OSM a data fissa, con checksum;
2. impronte riparate e altezze con la loro fonte;
3. edifici LoD1 estrusi sul terreno e strade drappeggiate sui suoi triangoli;
4. GLB quantizzati e compressi con meshopt;
5. il motore li carica per zona insieme al terreno.

L'attribuzione "© OpenStreetMap contributors" è sempre visibile sopra la scena.

## Cosa è stato fatto

| Tappa | Contenuto | PR |
|---|---|---|
| M3.1 Dati OSM | `fetch` da Overpass con data fissa (2026-12-01) e risposta normalizzata, fissata con sha256; `extract-osm` scrive i GeoJSON derivati sotto ODbL (1368 edifici, 777 strade) | #24 |
| M3.2 Pulizia ed altezze | Impronte riparate e semplificate in metri (shapely/GEOS); altezze da `height`, piani × 3,3 m o tipo di edificio, con la fonte registrata | #25 |
| M3.3 Estrusione | Solidi LoD1 chiusi con fondazione sotto il suolo, una mesh per zona con l'indice dell'edificio per vertice ([ADR-0013](../adr/0013-estrusione-degli-edifici.md)) | #26 |
| M3.4 Ottimizzazione | Posizioni al centimetro (uint16) e normali int8 in Python, meshopt senza perdita con Node; budget di draw call e triangoli per zona in CI ([ADR-0014](../adr/0014-compressione-dei-glb-del-mondo.md)) | #27 |
| M3.5 Strade | Nastri per genere senza sovrapposizioni, ritagliati sui triangoli del terreno e alzati di 0,2 m: niente z-fighting ([ADR-0015](../adr/0015-strade-drappeggiate.md)) | #28 |
| M3.6 Nel motore | Layer per trattamento (`terrain`, `solid`, `draped`), zone caricate in parallelo, `polygonOffset` sulle strade ([ADR-0016](../adr/0016-layer-delle-zone-nel-motore.md)); attribuzione OSM e TINITALY sempre visibile | #29 |

## Riscontri visivi

Le immagini vengono tutte dal container Docker dei test visivi (Chromium con SwiftShader, tempo congelato, DPR 1). Le prime due sono le immagini di riferimento dei test; le viste a livello strada sono state scattate con lo stesso ambiente per questo devlog. Pulsanti e attribuzione sono nascosti, come nei test.

![Vista dall'alto delle tre zone, da sud-est: edifici chiari sul terreno color terra, strade grigie. In basso Piazza del Popolo, a sinistra il Corso che sale verso ovest, in alto a destra Piazza San Paolo](img/m3/world-overview.png)

*Vista d'insieme* (bookmark `overview`). Il tracciato delle vie si legge tra i blocchi degli edifici. Gli edifici ai bordi sporgono dal terreno della loro zona: sono assegnati alla zona dal baricentro e non vengono tagliati (ADR-0013).

![Verso il nord: da sopra Piazza del Popolo verso Piazza San Paolo](img/m3/world-north.png)

*Verso il nord* (bookmark `north`), da sopra Piazza del Popolo verso Piazza San Paolo.

![A livello strada lungo il Corso Vittorio Emanuele: la carreggiata grigia sale tra i blocchi degli edifici, con un palazzo a corte in primo piano](img/m3/street-corso.png)

*Lungo il Corso*, camera a circa 30 m dal suolo, verso ovest. La carreggiata segue il terreno senza sfarfallii, anche lontano dalla camera, dove la precisione del depth buffer è minore. I cortili interni dei palazzi (multipoligoni OSM) restano aperti.

![Piazza del Popolo dall'alto a bassa quota: l'area della piazza appare color terra, circondata da carreggiate grigie](img/m3/street-popolo.png)

*Piazza del Popolo*. La piazza è ancora color terra: in OSM le piazze sono aree (`place=square`, `area:highway`), non linee `highway`, e lo snapshot di M3.1 non le contiene (limite noto, ADR-0015).

![Piazza San Paolo: edifici su un pendio, con carreggiate e un percorso pedonale più chiaro](img/m3/street-sanpaolo.png)

*Piazza San Paolo*, sul pendio. Strade ed edifici seguono la pendenza: la base degli edifici scende sotto il punto più basso del suolo, quindi nessun edificio resta sospeso.

## Misure

| Voce | Valore | Budget |
|---|---|---|
| Edifici in scena (tre zone) | 244 | — |
| Strade disegnabili | 772 su 777 (ponti e gallerie esclusi) | — |
| Peso per zona (terreno + edifici + strade) | 74,6 / 129,3 / 57,1 KiB | 3 MiB per zona |
| Mondo intero | 0,25 MiB | 20 MiB |
| Draw call per zona | 3 | ≤ 10 |
| Triangoli per zona | 4041 / 7112 / 2933 | ≤ 30 000 |
| Frame alla vista d'insieme | 9 draw call, 14 086 triangoli | ≤ 100 e ≤ 300 000 |
| Edifici: da float32 a quantizzati + meshopt | 655 → 159 KiB (−76%) | — |
| Chunk del viewer (motore + Three.js, gzip) | 194,2 KiB | — |
| JavaScript iniziale della pagina Esplora (gzip) | 2,1 KiB | 30 KiB |
| `dist/` totale | 1,64 MiB | 25 MiB |

## Cosa ho imparato / concetti 3D introdotti

- [LoD1 ed estrusione](../glossary-3d.md#lod1-ed-estrusione) e [solido chiuso](../glossary-3d.md#solido-chiuso): un'impronta più un'altezza diventa un prisma; la fondazione sotto il suolo evita edifici sospesi sui pendii.
- [Draw call](../glossary-3d.md#draw-call) e [merge](../glossary-3d.md#merge-e-batchedmesh): centinaia di edifici in una mesh e un materiale, una draw call per zona. È lo stesso ragionamento del problema N+1 delle query.
- [Quantizzazione](../glossary-3d.md#quantizzazione) e [meshopt](../glossary-3d.md#compressione-meshopt-e-ktx2): interi al centimetro, con la scala sul nodo; senza quantizzazione meshopt rende poco. Nel motore va quindi messo in scena il modello intero.
- [Depth buffer e z-fighting](../glossary-3d.md#depth-buffer-e-z-fighting): tre cause (attraversamento, sovrapposizione, precisione con la distanza) e tre rimedi: ritaglio sui triangoli, sottrazione tra generi, distacco con polygon offset.
- Colore per vertice ([mesh, geometria, materiale](../glossary-3d.md#mesh-geometria-materiale)): tre generi di strada con un materiale solo.

## Problemi e soluzioni

- **Overpass instabile**: risponde spesso 502. I download si ripetono con attese crescenti, e la risposta si normalizza prima del checksum, perché i metadati cambiano a ogni richiesta.
- **Binding Python di meshoptimizer**: sono progetti di terzi in versione alfa. La pipeline chiama invece l'encoder ufficiale in Node, già fissato per il modello di prova (ADR-0014).
- **Baricentro sul confine fra due zone**: l'assegnazione usa rettangoli semiaperti `[min, max)`, così ogni edificio finisce in una sola zona.
- **Strade sotto i crinali del terreno**: campionando il raster la strada attraversava i triangoli della TIN. Il ritaglio sui triangoli stessi la rende parallela al terreno ovunque.
- **Attribuzione sotto la piega**: in basso a destra, come nelle mappe web, non era visibile al caricamento né su un portatile da 720 px né su smartphone. È stata spostata in alto, sotto i pulsanti, e il test lo verifica.
- **Test di memoria**: con più layer per zona i contatori attesi sono la somma dei layer delle zone lontane, non più uno per zona.

## Decisioni

- [ADR-0013](../adr/0013-estrusione-degli-edifici.md) — estrusione degli edifici
- [ADR-0014](../adr/0014-compressione-dei-glb-del-mondo.md) — quantizzazione e compressione dei GLB del mondo
- [ADR-0015](../adr/0015-strade-drappeggiate.md) — strade drappeggiate
- [ADR-0016](../adr/0016-layer-delle-zone-nel-motore.md) — layer delle zone nel motore

## Limiti noti

- **Altezze stimate**: 1341 edifici OSM su 1368 non hanno né `height` né `building:levels`; l'altezza viene dal tipo di edificio. Un rilievo o i dati dello studio la migliorerebbero.
- **Piazze assenti** dal layer delle strade: serve una query Overpass estesa alle aree e un nuovo snapshot.
- **Ponti e gallerie** esclusi; marciapiedi non separati dalla carreggiata.
- **Bordi delle zone**: gli edifici sporgono dal terreno della zona a cui appartengono.
- **Percorso Corso – Piazza San Paolo**: secondo OSM le due zone non si collegano; da verificare con lo studio.

## Prossimi passi

- **M4 — Luoghi e punti di interesse** (`v0.5.0`):
  - schemi dei contenuti e `content:check`;
  - dati dei tre luoghi;
  - segnaposto procedurali delle chiese, sostituiti dai GLB quando ci sono;
  - POI selezionabili con mouse, touch e tastiera.
- Da fare con il proprietario: confronto con foto e ortofoto (licenza), misure su telefono reale, verifica del percorso Corso – Piazza San Paolo.
