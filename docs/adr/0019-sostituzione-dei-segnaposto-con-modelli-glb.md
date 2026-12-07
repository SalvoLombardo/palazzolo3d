# ADR-0019: Sostituzione dei segnaposto con modelli GLB e pipeline degli asset

- **Stato:** Accettato (2026-12-07)
- **Data:** 2026-12-07
- **Decisori:** sviluppo (decisione non bloccante: due dipendenze di sviluppo con licenza permissiva, non distribuite, reversibili)
- **Collegati:** [roadmap M4.4](../roadmap.md), [ADR-0008](0008-caricamento-degli-asset.md), [ADR-0014](0014-compressione-dei-glb-del-mondo.md), [ADR-0018](0018-segnaposto-procedurali-dei-monumenti.md), [architettura §8](../architecture.md#8-segnaposto-e-sostituzione-con-modelli-glb), [pipeline degli asset](../asset-pipeline.md), [budget](../performance.md)

## Contesto

Con M4.3 ogni monumento ha un segnaposto procedurale. M4.4 chiude il ciclo promesso dall'architettura: **mettendo `<assetId>.glb` in `public/models/`, il monumento appare senza toccare il codice**. Il modello deve arrivare ottimizzato e validato, a partire da un export di Blender.

Restavano da decidere:

- come il sito sa quali modelli esistono, senza richieste a vuoto (404 in console);
- come avviene lo scambio fra segnaposto e modello, e quando la scena si considera pronta;
- come verificare il percorso "modello presente / assente" con i test;
- con quali strumenti ottimizzare e validare i GLB, visto che `@gltf-transform/functions` è escluso (ADR-0008: porta con sé `sharp`, pacchetto nativo con binari LGPL e script di installazione);
- come rendere verificabili, senza Blender installato, le regole di modellazione.

## Opzioni considerate

**Elenco dei modelli**

1. **`asset-manifest.json` scritto da uno script e versionato.**
   - Contro: va rigenerato a mano a ogni modello. Dimenticarlo significa un modello presente ma invisibile, contro l'obiettivo "senza modifiche".
2. **Modulo virtuale di Vite generato in build** dal contenuto di `public/models/` (scelta).
   - Pro: è sempre allineato ai file, anche in `npm run dev`, dove la cartella è osservata e la pagina si ricarica.
   - Pro: l'impronta sha256 entra nell'URL (`?v=`) e la cache del browser non serve mai un modello vecchio.
3. **Richiesta HEAD al GLB a runtime.**
   - Contro: un 404 per ogni monumento senza modello, più una richiesta in più per ognuno.

**Scambio e prontezza**

1. **Il segnaposto subito, il modello quando arriva** (scelta): il nodo del monumento (`monument-<id>`) porta posizione e azimut; dentro c'è prima il segnaposto, poi il modello.
   - Il segnaposto si libera (`dispose`) solo dopo lo scambio. Se il modello fallisce resta il segnaposto, e il `ZoneManager` emette `model-failed`.
   - La prontezza iniziale del motore aspetta anche i modelli delle zone iniziali: i test visivi vedono sempre lo stato finale.
2. **Niente segnaposto mentre il modello carica.**
   - Contro: un buco nella scena proprio nel punto più importante, su reti lente.

**Test del percorso presente/assente**

1. **Due build** (con e senza un GLB): costose, e diverse da ciò che si pubblica.
2. **Monumenti nella scena di prova** (scelta): `test-pillar` ha il GLB di prova, `test-chapel` no. Una sola build, lo stesso codice del mondo vero; l'e2e verifica quali URL sono richiesti e cosa mostra ogni monumento.

**Strumenti di `assets:build`**

1. **`@gltf-transform/functions`** (dedup, weld, quantize, resize).
   - Contro: richiede `sharp`, escluso per ADR-0008.
2. **Quantizzazione scritta a mano** con `@gltf-transform/core`, come nella pipeline Python.
   - Contro: per modelli arbitrari (gerarchie di nodi, mesh condivise) è molto più delicata che per le mesh del mondo, che scriviamo noi.
3. **gltfpack (meshoptimizer, MIT) e glTF-Validator (Khronos, Apache-2.0)** (scelta).
   - gltfpack 1.3.0 è la versione WebAssembly ufficiale, dallo stesso autore e alla stessa versione dell'encoder meshopt che usiamo già. Unisce le mesh con lo stesso materiale, elimina i dati inutilizzati, ottimizza l'ordine dei vertici e li quantizza.
   - glTF-Validator è il validatore di riferimento della specifica.
   - Nessuno dei due ha dipendenze transitive né script di installazione.
   - La conversione delle texture di gltfpack richiede un eseguibile `basisu` che la versione WebAssembly non può lanciare: per il KTX2 si riusa KTX-Software in Docker (ADR-0008).

**Ridimensionamento delle texture**

1. **Automatico**: richiederebbe una libreria nativa per le immagini.
   - Contro: nasconde un problema di modellazione. Chi modella vedrebbe una texture diversa da quella pubblicata.
2. **Errore con indicazione** (scelta): lato potenza di 2 ed entro il budget, da correggere in Blender.

**Regole di Blender**

1. **Tutto in `bpy`**: verificabile solo dentro Blender, che non è installato in CI né oggi in locale.
2. **Regole pure in `monument_rules.py`** (scelta), solo libreria standard e Python 3.11 come quello di Blender.
   - `check_scene.py` raccoglie i dati con `bpy`, e `export_monument.py` esporta solo se non ci sono errori.
   - pytest le testa dalla pipeline (`pythonpath`), e ruff e mypy le controllano in CI.

## Decisione

- **Manifest**: modulo virtuale `virtual:palazzolo/asset-manifest`, generato dal plugin Vite in `scripts/lib/asset-manifest.ts`.
  - Per ogni modello registra file, sha256, peso, draw call e triangoli.
  - L'app passa al motore l'URL con l'impronta (`modelUrl`) solo per i monumenti che hanno un GLB.
- **Motore**: il segnaposto si mostra subito e viene sostituito dal modello caricato con `AssetManager`, poi liberato.
  - `describeMonuments` dice per ogni monumento cosa mostra; lo usano la sonda dei test e l'e2e.
  - La prontezza iniziale aspetta i modelli.
- **Budget dei modelli** in `budgets.json` (`models`), verificati in due punti:
  - `check:budgets` controlla ogni GLB di `dist/models/`, anche uno copiato a mano: peso, draw call, triangoli;
  - `assets:build` controlla anche materiali e lati delle texture.
- **`npm run assets:build`** porta ogni GLB da `assets-src/exports/` a `public/models/`. Non scrive nulla se un passo fallisce. I passi:
  1. glTF-Validator sul sorgente, che deve avere zero errori;
  2. regole del progetto;
  3. gltfpack senza compressione;
  4. validazione del risultato quantizzato, l'ultima che può leggere i vertici;
  5. budget di draw call e triangoli;
  6. KTX2 (ETC1S per i colori, UASTC per i dati);
  7. meshopt senza perdita, metodo `QUANTIZE` come ADR-0014;
  8. validazione finale e budget di peso.
- **Blender**: `blender/scripts/monument_rules.py` (regole pure), `check_scene.py` e `export_monument.py`. Gli script `bpy` sono scritti sulla documentazione dell'API ma non ancora eseguiti in Blender (non installato): il primo export vero li collauderà.

## Conseguenze

- Positive:
  - un modello appare copiando un file, oppure con `assets:build` da un export di Blender; nessuna modifica al codice o ai contenuti;
  - errori di export e budget emergono prima del sito, con messaggi che dicono cosa correggere in Blender;
  - un modello mancante non produce richieste, e uno rotto lascia il segnaposto;
  - la scena di prova copre entrambi i rami in ogni build.
- Negative / costi accettati:
  - due dipendenze di sviluppo in più (gltfpack ~350 kB, gltf-validator ~380 kB), senza tipi: dichiarazioni minime in `scripts/types/`;
  - il validatore non conosce `EXT_meshopt_compression` né `KHR_texture_basisu`. Sul file finale li segnala come avvisi, e per questo i vertici si validano prima della compressione;
  - gltfpack toglie i nomi dei nodi e unisce le mesh: quando arriveranno i LOD (`-lod0`, `-lod1`) servirà l'opzione `-kn` e una revisione di questo ADR;
  - `assets-src/` non esiste ancora. La scelta fra Git LFS e i sorgenti fuori dal repository resta aperta fino al primo modello vero (asset-pipeline.md).
- Cosa ci farebbe rivedere la decisione:
  - il primo export reale da Blender: impostazioni dell'esportatore, raccolta dei dati in `check_scene.py`;
  - modelli che superano i budget pur essendo ben fatti;
  - un validatore aggiornato che supporti meshopt e KTX2, che permetterebbe una sola validazione finale.
