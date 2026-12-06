# ADR-0011: Output della pipeline: GLB scritti in proprio e manifest del mondo come contratto

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza nuova, nessun servizio)
- **Collegati:** [roadmap M2.3.3](../roadmap.md), [data-pipeline](../data-pipeline.md), [architettura](../architecture.md), [ADR-0004](0004-contenuti-data-driven-validati-da-schema.md), [ADR-0008](0008-caricamento-degli-asset.md), [ADR-0010](0010-mesh-del-terreno.md)

## Contesto

M2.3.3 chiude l'elaborazione del terreno. La pipeline deve:

- scrivere un GLB per zona;
- scrivere il **manifest del mondo** con cui il motore scopre zone e file (M2.4, M2.5);
- produrre lo stesso output, byte per byte, a ogni esecuzione sugli stessi input.

La documentazione indicava **trimesh** per l'export glTF e un `WorldManifestSchema` tra gli schemi Zod (ADR-0004), senza fissarne il contenuto.

Ci sono due vincoli:

- il manifest è letto dal browser e decide quali file caricare, quindi non deve poter indicare risorse di terzi (docs/security.md);
- i GLB generati si versionano in `public/world/` (docs/data-pipeline.md, "Cosa si versiona").

## Opzioni considerate

**Scrittura del GLB**

1. **trimesh** (MIT).
   - Pro: export glTF pronto; servirà forse per gli edifici (M3).
   - Contro: per una mesh con posizioni, normali e indici porta un'API ampia; il file contiene i metadati che sceglie trimesh e il suo ordine delle chiavi, che può cambiare tra versioni e rompere il determinismo senza che il nostro codice cambi.
2. **pygltflib** (MIT): modello a oggetti di glTF. Bisogna comunque comporre a mano buffer, view e accessor.
3. **Scrittore proprio** (`palazzolo_pipeline/gltf.py`, circa 100 righe con `struct` e `json`).
   - Pro: nessuna dipendenza; ogni byte deciso da noi; il formato si studia leggendo il codice.
   - Contro: va testato con un lettore indipendente e con il loader vero (GLTFLoader di Three.js).

**Compressione**

1. **meshopt subito**, come per i modelli (ADR-0008).
   - Contro: richiede glTF Transform (npm) dopo la pipeline Python, con un passo in più per file di 8–16 KB.
2. **GLB non compressi per ora**: 32 KB per tre zone, contro un budget di 3 MB per zona.

## Decisione

- **GLB scritti in proprio, non compressi.** I file contengono:
  - una sola mesh indicizzata con posizioni, normali e un materiale PBR opaco;
  - indici a 16 bit quando bastano;
  - nelle `extras` il numero di vertici e triangoli della superficie, che precedono le gonne;
  - nessuna data e JSON compatto con ordine delle chiavi fisso.
- **Manifest del mondo** in `public/world/manifest.json`, accanto ai GLB in `public/world/terrain/`. Schema Zod `WorldManifestSchema` (`src/content/schema/worldManifest.ts`), esportato in `schemas/world-manifest.schema.json` e usato dalla pipeline prima di scrivere. Contiene:
  - versione del formato e della pipeline, sistema di riferimento e origine;
  - per zona, una scatola in coordinate di scena e un file per layer, con SHA-256, byte e triangoli;
  - le fonti dei dati, con licenza, attribuzione e SHA-256.
- **Percorsi solo relativi**: minuscole, cifre, trattini, `/` tra cartelle ed estensione `.glb`. La forma stessa esclude URL, percorsi assoluti e `..`.
- **`validate`** controlla:
  - schema e regole del manifest;
  - impronte e pesi dei file;
  - coincidenza dell'origine con `content/world.json`;
  - assenza di GLB orfani.

  Lo stesso controllo gira in pytest, quindi in CI.
- **Budget**: `npm run check:budgets` legge il manifest in `dist/` e misura i file veri di ogni zona: ≤ 3 MiB per zona, ≤ 20 MiB in tutto (docs/performance.md).

## Attuazione nel motore (M2.4.1)

- Il viewer **importa** il manifest invece di scaricarlo (`src/app/explore/scenes.ts`): finisce nel chunk del viewer (circa 2 KB), senza una richiesta in più e senza convalidare JSON nel browser (Zod non entra nel bundle).
- La convalida si sposta in **build**: la pagina Esplora chiama `parseWorldManifest`, e un manifest rotto ferma `astro build`. Gli stessi file sono controllati da Vitest, che li legge con GLTFLoader di Three.js, e da pytest.
- L'URL di ogni GLB porta l'impronta come chiave di cache (`terrain/<zona>.glb?v=<primi 16 caratteri dello SHA-256>`). Il chunk del viewer ha l'hash nel nome, quindi quando la pipeline rigenera un file cambiano sia il chunk sia l'indirizzo del GLB.

## Conseguenze

- Positive:
  - il motore riceverà da un solo file, già validato, tutto ciò che serve per caricare le zone;
  - chi modifica un GLB a mano o dimentica di rigenerare il manifest viene fermato dai test;
  - un'origine cambiata in `world.json` senza rigenerare il mondo non passa inosservata.
- Negative / costi accettati:
  - lo scrittore copre solo ciò che usiamo; texture, più mesh o più materiali andranno aggiunti quando serviranno, ciascuno con i suoi test;
  - i GLB del terreno non sono compressi: quando il peso crescerà (zone più grandi, DTM a 2 m) si aggiungerà meshopt, probabilmente con lo stesso glTF Transform dei modelli;
  - i file in `public/world/` non hanno l'hash nel nome, quindi la cache del browser li rivalida a ogni visita; lo SHA-256 nel manifest permetterà di usare l'impronta come chiave di cache quando il motore li caricherà (M2.4).
- Cosa ci farebbe rivedere la decisione:
  - edifici con geometrie complesse (M3) per cui trimesh offra operazioni che non vogliamo riscrivere (estrusioni, unioni): in quel caso trimesh entrerebbe per la geometria, mentre la scrittura del GLB resterebbe nostra;
  - GLB oltre qualche centinaio di KB per zona: compressione meshopt.
