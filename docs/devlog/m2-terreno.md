# M2 — Terreno (v0.3.0, 2026-12-06)

## In sintesi

La pagina Esplora non mostra più solo la scena di prova: c'è il **terreno vero di Palazzolo Acreide**. Il percorso è completo, dal dato grezzo al browser:

1. il DEM pubblico TINITALY (10 m, CC BY 4.0) viene scaricato con checksum;
2. viene campionato in UTM 33N;
3. diventa una mesh TIN adattiva per zona, con le gonne sui bordi;
4. viene scritto in GLB deterministici con il manifest del mondo;
5. il motore lo carica e lo scarica secondo la posizione della camera, che non può scendere sotto il suolo.

Le zone sono tre: Piazza del Popolo, Corso Vittorio Emanuele e Piazza San Paolo.

## Cosa è stato fatto

| Tappa | Contenuto | PR |
|---|---|---|
| M2.1 Sistema di coordinate | Origine al centro di Piazza del Popolo (da OSM), conversioni UTM ↔ scena in TypeScript e Python con gli stessi vettori di test ([ADR-0003](../adr/0003-sistema-di-coordinate.md)) | #18 |
| M2.2 Acquisizione DEM | Zone e area di interesse in `content/world.json` con schema Zod; `palazzolo-pipeline fetch` con lock sha256. M2.2.3 (DTM SITR 2 m) **rimandato**: licenza non confermata, il prototipo usa solo TINITALY (decisione del proprietario del 2026-12-05) | #19 |
| M2.3 Elaborazione terreno | Raster di lavoro (`prepare`); TIN adattiva con errore ≤ 0,25 m e tutti i nodi di bordo ([ADR-0010](../adr/0010-mesh-del-terreno.md)); GLB scritti in proprio e manifest del mondo come contratto ([ADR-0011](../adr/0011-output-della-pipeline.md)) | #20 |
| M2.4 Terreno nel motore | Layer del terreno e `environment`; quota del suolo (`GroundHeight`) e camera sempre almeno 2 m sopra il suolo | #21 |
| M2.5 Streaming delle zone | `ZoneStreamer` con raggi e isteresi, `zoneManager` con annullamento all'arrivo e dispose ([ADR-0012](../adr/0012-streaming-delle-zone.md)) | #22 |

## Riscontri visivi

Le immagini sono quelle di riferimento dei test visivi: le genera Chromium con SwiftShader nel container Docker, con tempo congelato e DPR 1.

![Vista d'insieme: le tre zone dall'alto, da sud-est. In basso Piazza del Popolo, a sinistra il Corso che sale verso ovest, in alto a destra Piazza San Paolo, circa 300 m più a nord](img/m2/world-overview.png)

*Vista d'insieme* (bookmark `overview`): camera a 950 m dal bersaglio, circa 25° dalla verticale. Si vede la forma delle zone come rettangoli UTM. Si vedono anche gli spazi fra Piazza del Popolo e Piazza San Paolo, che non si toccano: il terreno esiste solo dove ci sono zone.

![Verso il nord: da sopra Piazza del Popolo, in primo piano, verso Piazza San Paolo al centro](img/m2/world-north.png)

*Verso il nord* (bookmark `north`): da sopra Piazza del Popolo verso Piazza San Paolo. Se il nord fosse dalla parte sbagliata la piazza non sarebbe al centro; lo controlla anche un test unitario, "Nord → z < 0".

### Confronto con il rilievo reale: cosa è stato verificato e cosa no

La roadmap chiede un confronto fra il rilievo reale (foto o ortofoto) e la scena.

**Verificato**, con dati e test:

- **orientamento**: Piazza San Paolo risulta circa 300 m a nord di Piazza del Popolo e il Corso a ovest, come sulla mappa OSM da cui vengono le zone;
- **quote**: il terreno di Piazza del Popolo sta fra 673 e 689 m s.l.m. (scatola del manifest più i 670 m dell'origine), coerente con i circa 670 m indicati per il paese. Il Corso e Piazza San Paolo arrivano a circa 634 m nel punto più basso delle loro scatole;
- **fedeltà al DEM**: errore verticale massimo di 0,25 m rispetto al raster in ogni nodo (pytest, anche su terreni casuali).

**Non ancora fatto**: il confronto visivo con foto o ortofoto. Serve un'immagine con licenza compatibile con l'uso pubblico e commerciale. Le ortofoto regionali hanno la stessa licenza non confermata del DTM SITR (M2.2.3). Le foto vanno scattate sul posto o fornite dallo studio. Resta da fare insieme alla verifica del percorso fra il Corso e Piazza San Paolo: secondo OSM le due zone non si collegano.

## Misure

| Voce | Valore | Budget |
|---|---|---|
| Triangoli del terreno (3 zone, gonne comprese) | 338 + 732 + 376 = 1446 | — |
| Draw call del mondo | 3 (una per zona) | — |
| Peso dei GLB | 8,0 + 15,4 + 8,5 KiB = 31,9 KiB | 3 MiB per zona, 20 MiB in tutto |
| Chunk del viewer (motore + Three.js, gzip) | 193,3 KiB | — |
| JavaScript iniziale della pagina Esplora (gzip) | 2,1 KiB | 30 KiB |
| `dist/` totale | 1,41 MiB | 25 MiB |

La TIN usa da 2 a 6 volte meno triangoli della griglia regolare (166–488 triangoli di superficie per zona contro 576–1440). Le misure su un telefono reale restano da fare insieme alla verifica di M1.4.2.

## Cosa ho imparato / concetti 3D introdotti

- [Sistema di coordinate](../glossary-3d.md#sistema-di-coordinate) e [proiezione UTM](../glossary-3d.md#proiezione-utm): scena in metri attorno a un'origine vicina, così le coordinate restano piccole e la [precisione float32](../glossary-3d.md#precisione-float32) basta.
- [DEM, DTM, DSM](../glossary-3d.md#dem-dtm-dsm), [TIN](../glossary-3d.md#tin) e [gonne](../glossary-3d.md#gonne-skirts): una mesh adattiva mette triangoli dove il terreno cambia. Le gonne e i nodi di bordo condivisi evitano fessure fra le zone.
- [glTF e GLB](../glossary-3d.md#gltf-e-glb) dall'interno: buffer, bufferView e accessor scritti byte per byte in Python, per avere file deterministici.
- [Quota del suolo](../glossary-3d.md#quota-del-suolo): coordinate baricentriche (come fa la GPU) e una griglia uniforme come indice spaziale.
- [Streaming delle zone](../glossary-3d.md#streaming-delle-zone): distanza da un AABB, isteresi, macchina a stati con annullamento all'arrivo.

## Problemi e soluzioni

- **mypy e scipy**: scipy non ha tipi propri; si usa `scipy-stubs`, solo in sviluppo e fissato a una versione.
- **Inquadrature**: la prima vista d'insieme tagliava Piazza del Popolo. Si è corretta guardando le immagini generate, e un test unitario verifica che ogni zona entri nell'inquadratura.
- **E2e dello zoom estremo**: alla prima versione il limite non interveniva mai, perché la distanza minima dal suolo era 2,42 m. Ora il test porta il bersaglio sul tratto in salita e verifica che almeno una lettura sia esattamente al limite: un test che non mette alla prova il limite non prova nulla.
- **Soglia di copertura dei rami** (80% su `src/engine/world`): i ripieghi `??` non testati la facevano scendere. In `GroundHeight` i triangoli ora si copiano in tuple compatte, che hanno anche meno rami.
- **Annullamento nello streaming**: un download condiviso dall'`AssetManager` non si interrompe. Si annulla all'arrivo, restituendo l'handle, e l'e2e lo prova trattenendo la risposta con `page.route`.
- **Script dei test visivi**: usa `$*`, quindi un filtro `-g` con spazi si spezza. Si usano filtri senza spazi.

## Decisioni

- [ADR-0003](../adr/0003-sistema-di-coordinate.md) — sistema di coordinate (accettato in M2.1)
- [ADR-0010](../adr/0010-mesh-del-terreno.md) — mesh del terreno
- [ADR-0011](../adr/0011-output-della-pipeline.md) — output della pipeline
- [ADR-0012](../adr/0012-streaming-delle-zone.md) — streaming delle zone
- Solo TINITALY per il prototipo (decisione del proprietario, 2026-12-05; M2.2.3 rimandato)

## Prossimi passi

- **M3 — Edifici e strade da OSM** (`v0.4.0`):
  - snapshot OSM riproducibile (query Overpass a data fissa, ODbL con attribuzione);
  - pulizia delle geometrie e altezze con la loro fonte;
  - edifici LoD1 posati sul DEM, uniti per zona e per materiale;
  - strade drappeggiate sul terreno senza z-fighting;
  - attribuzione "© OpenStreetMap contributors" sempre visibile.

  I nuovi layer si affiancano a `placeTerrain` dentro il `zoneManager`.
- Da fare con il proprietario: confronto con foto e ortofoto, misure su telefono reale, verifica del percorso Corso – Piazza San Paolo.
