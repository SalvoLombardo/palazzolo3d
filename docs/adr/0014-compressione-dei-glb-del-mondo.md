# ADR-0014: GLB del mondo: quantizzazione in Python, compressione meshopt senza perdita con Node

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza nuova, librerie già fissate per ADR-0008)
- **Collegati:** [roadmap M3.4](../roadmap.md), [prestazioni](../performance.md), [ADR-0008](0008-caricamento-degli-asset.md), [ADR-0010](0010-mesh-del-terreno.md), [ADR-0011](0011-output-della-pipeline.md), [ADR-0013](0013-estrusione-degli-edifici.md)

## Contesto

Con M3.3 gli edifici delle tre zone pesano 655 KiB di GLB in float32, contro 32 KiB di terreno. Il prodotto coprirà tutto il centro storico. La roadmap (M3.4.1) chiede:

- export GLB con meshopt (`EXT_meshopt_compression`, come i modelli: ADR-0008);
- budget di draw call e triangoli per zona verificati in CI.

ADR-0011 aveva rimandato la compressione a quando i file avessero superato qualche centinaio di KB, "probabilmente con lo stesso glTF Transform dei modelli".

Misure sui GLB reali degli edifici di Piazza del Popolo (205 KB):

| Variante | Byte | Con gzip |
|---|---|---|
| float32, nessuna compressione | 204 812 | 41 783 |
| meshopt senza quantizzazione | 75 404 | 44 177 |
| **posizioni uint16 al cm, normali int8, poi meshopt** | **48 720** | **23 608** |

Senza quantizzazione meshopt rende poco: i float32 hanno byte poco ripetitivi. Il guadagno vero viene dal passare a interi. Lo script dei budget misura i byte grezzi, perché il CDN potrebbe non comprimere i GLB (ADR-0011).

Vincoli:

- l'encoder ufficiale di meshoptimizer esiste per C++ e JavaScript; per Python ci sono solo binding di terzi, in versione alfa;
- la pipeline Python possiede la geometria e il manifest, che contiene le impronte sha256 dei file finali;
- il terreno ha requisiti propri: i vertici sul bordo comune a due zone devono coincidere esattamente (ADR-0010), e il motore ne legge i triangoli per la quota del suolo.

## Opzioni considerate

**Dove comprimere**

1. **Binding Python di meshoptimizer** (`meshoptimizer` 0.2.x alfa, `almeshopt`).
   - Pro: tutto in Python.
   - Contro: progetti di terzi giovani, wheel nativi da verificare. Una dipendenza poco matura per una funzione critica.
2. **Codec meshopt riscritto in Python.**
   - Contro: centinaia di righe di un formato binario delicato, da mantenere in proprio.
3. **Un passo separato in Node**, lanciato a mano dopo `build`, che riscrive file e manifest.
   - Contro: due comandi da ricordare nell'ordine giusto, e due linguaggi che scrivono lo stesso manifest.
4. **Node chiamato dalla pipeline per ogni GLB** (stdin → stdout), con glTF Transform e l'encoder ufficiale (scelta).
   - Pro: un solo comando; le impronte si calcolano sui byte finali; librerie e versioni sono quelle del modello di prova, già fissate e verificate.
   - Contro: `build` richiede Node e `npm ci`. Il repository li richiede comunque, e la CI della pipeline li installa.

**Chi decide la perdita**

1. **Filtri lossy di glTF Transform** (metodo `FILTER`).
   - Contro: le scelte con perdita finirebbero lontano dai test di geometria.
   - Contro: senza `@gltf-transform/functions`, esclusa per ADR-0008, la quantizzazione delle posizioni andrebbe comunque scritta a mano.
2. **Quantizzazione nello scrittore GLB Python, compressione senza perdita in Node** (scelta).
   - Pro: Python fissa i valori (passo di 1 cm, normali a 8 bit) e pytest li verifica.
   - Pro: Node applica solo un codec che restituisce esattamente gli stessi interi, verificato da Vitest.

**Cosa comprimere**

1. **Terreno ed edifici.**
   - Contro: con una quantizzazione per zona, i vertici di bordo di due zone vicine non coinciderebbero più (fessure di qualche millimetro).
   - Contro: il guadagno sarebbe di circa 20 KiB.
2. **Solo gli edifici** (scelta). Il terreno resta float32: si ripenserà con il terreno di contorno o con il DTM a 2 m.

**Merge per materiale**

Gli edifici usano un solo materiale, quindi una draw call per zona. Materiali per tipo di edificio (chiese, ruderi) costerebbero una draw call ciascuno: si aggiungeranno solo se la revisione visiva della scena (M3.6) lo chiederà.

## Decisione

- **Quantizzazione** (`gltf.py`, `GltfMesh.quantization_step`, estensione `KHR_mesh_quantization` richiesta):
  - posizioni come uint16, multipli di 1 cm a partire dal minimo della mesh; il nodo porta la traslazione (il minimo) e la scala (il passo); errore massimo di 5 mm; zone fino a 655 m per lato;
  - normali int8 normalizzate;
  - elementi allineati a 4 byte con `byteStride`;
  - l'indice dell'edificio resta float32: in sequenze di valori uguali meshopt lo riduce quasi a zero.
- **Compressione.**
  - `scripts/compress-glb.ts` (logica in `scripts/lib/meshopt.ts`) applica `EXT_meshopt_compression` con il metodo senza filtri ed è deterministico.
  - La pipeline lo chiama da `compression.py` per ogni GLB degli edifici, con un timeout; i guasti diventano errori del comando.
  - Il compressore si può sostituire nei test, come il downloader.
- **Manifest.** Le scatole delle zone usano le posizioni ricostruite dagli interi: la scatola contiene ciò che la GPU disegnerà.
- **Budget di rendering per zona** (`budgets.json` → `world.maxZoneDrawCalls` = 10, `world.maxZoneTriangles` = 30 000). Si leggono dal blocco JSON dei GLB veri in `dist/` (`scripts/lib/glb.ts`). Motivazione in docs/performance.md.

## Conseguenze

- **Peso.** Edifici da 655 a 159 KiB (−76%); il mondo intero pesa 191 KiB. Draw call per zona: 2 su 10; triangoli: al massimo 5280 su 30 000.
- **Motore.** Il motore ha già il decoder meshopt (ADR-0008). In M3.6 il layer degli edifici dovrà aggiungere in scena il nodo con la sua scala, non solo la geometria. Il test Vitest lo documenta: posizioni `Uint16Array` e `mesh.scale` = 0,01.
- **Requisiti.** `palazzolo-pipeline build` richiede Node (`.nvmrc`) e `npm ci`; il job `pipeline` della CI li installa.
- **Lavoro futuro.** Il terreno resta non compresso. Se crescerà (terreno di contorno, DTM a 2 m), lo stesso percorso funziona con una quantizzazione che conservi i bordi comuni, per esempio passo e origine globali invece che per zona.
