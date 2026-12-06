# ADR-0012: Streaming delle zone: distanza dalla camera alla scatola della zona, con isteresi

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza nuova, nessun servizio)
- **Collegati:** [roadmap M2.5](../roadmap.md), [architettura §6](../architecture.md#6-il-modello-del-mondo-zone-e-layer), [prestazioni](../performance.md), [ADR-0008](0008-caricamento-degli-asset.md), [ADR-0011](0011-output-della-pipeline.md)

## Contesto

Il mondo è diviso in zone, ciascuna con i propri file (ADR-0011). Nel prototipo le zone sono tre e pesano 32 KiB in tutto: starebbero in memoria insieme senza problemi. Il prodotto completo, però, coprirà tutto il centro storico, con edifici, strade, monumenti e arredi per zona. Su un telefono non si potrà tenere tutto in memoria GPU. L'architettura (§6) prevede quindi lo **streaming**: caricare le zone vicine alla camera e scaricare quelle lontane, con un raggio di scaricamento più grande di quello di caricamento (isteresi).

Restavano da decidere:

- da quale punto misurare la distanza e verso cosa;
- come si annulla un caricamento che non serve più, dato che l'`AssetManager` (ADR-0008) condivide i download e non li interrompe;
- dove sta la logica nel motore e chi fornisce zone e raggi.

Vincoli:

- il motore non conosce Palazzolo (`src/engine/` riceve dati già validati);
- il lavoro per frame deve essere minimo e senza allocazioni (docs/performance.md);
- la logica deve essere verificabile in Node, con un percorso simulato della camera (criterio della roadmap).

## Opzioni considerate

**Cosa misurare**

1. **Tutto caricato, nessuno streaming.**
   - Pro: nessun codice.
   - Contro: rimanda il problema a quando sarà più difficile da introdurre; l'architettura chiede di provarlo da subito.
2. **Distanza orizzontale dal bersaglio dell'orbita.**
   - Pro: carica ciò che si sta guardando.
   - Contro: ignora la distanza della camera; da 1200 m d'altezza tutto risulterebbe "vicino". Richiede inoltre al motore di esporre il bersaglio a chi gestisce il mondo.
3. **Distanza 3D dalla posizione della camera alla scatola (AABB) della zona.**
   - Pro: si misura dal punto da cui si guarda, quota compresa; la scatola è già nel manifest; il calcolo è una manciata di operazioni per zona.
   - Contro: una zona alle spalle della camera resta caricata anche se non si vede.
4. **Visibilità nel frustum della camera.**
   - Pro: carica solo ciò che è inquadrato.
   - Contro: ogni rotazione caricherebbe e scaricherebbe zone; per evitarlo servirebbe comunque una distanza.

**Come annullare**

- **A. Interrompere il download** (`AbortController` fino al `fetch`). L'`AssetManager` condivide i download fra chi chiede lo stesso file, e `GLTFLoader` non accetta un segnale di interruzione. Si dovrebbe riscrivere il caricamento.
- **B. Annullare all'arrivo.** Il download prosegue; quando arriva, se la zona non serve più, l'handle torna subito alla cache, che libera il modello senza averlo mai messo in scena. Se la camera torna indietro prima dell'arrivo, il download già in corso viene riusato.

## Decisione

**Opzione 3 con annullamento B.**

- **`world/zoneStreaming.ts`**: logica pura. Contiene `distanceToBox` e `ZoneStreamer`.
  - Una zona entra quando la camera è a `loadRadius` o meno dalla sua scatola ed esce oltre `unloadRadius`. I raggi vengono rifiutati se `unloadRadius < loadRadius`.
  - Per frame restituisce solo i cambiamenti. Nei frame senza cambiamenti restituisce sempre lo stesso array vuoto, senza allocazioni.
- **`world/ZoneManager.ts`**: sottosistema `zoneManager({ zones, radii, onEvent })`.
  - Ogni zona ha uno stato: `unloaded`, `loading`, `loaded` o `failed`.
  - Lo stato si riallinea quando la zona cambia (entra o esce) e quando arrivano i suoi file.
  - All'avvio si attendono le zone vicine alla camera iniziale: il primo frame mostra già il terreno, e se una di queste zone non si carica l'avvio fallisce.
  - Dopo l'avvio un errore viene segnalato con un evento e si riprova solo al prossimo ingresso nella zona, non a ogni frame.
  - Gli eventi (`loading`, `loaded`, `cancelled`, `unloaded`, `failed`) vanno a `app/` tramite una callback.
- **Layer di zona**: `world/terrainLayer.ts` diventa `placeTerrain(asset, ground)`. È una funzione sincrona: mette in scena un modello già arrivato e registra la superficie nella quota del suolo; il suo `dispose()` la ritira. I layer futuri (edifici, strade) seguiranno lo stesso schema. Il gestore delle zone resta l'unico che affronta l'asincronia e le gare.
- **Raggi del mondo** (`src/app/explore/scenes.ts`): 1100 m per il caricamento e 1300 m per lo scaricamento.
  - Dalla vista d'insieme la zona più lontana è a circa 960 m, quindi ogni bookmark parte con tutte le zone (un test lo verifica).
  - Lo scaricamento interviene solo ai margini della navigazione: è lì che lo provano gli e2e.

## Conseguenze

- **Positive**
  - Lo streaming esiste ed è provato da subito.
    - Unit: un percorso simulato produce la sequenza attesa di eventi; un'oscillazione sul confine non produce sfarfallio; ci sono test per annullamento, ripresa del download in corso, errori e chiusura.
    - E2e: zone scaricate e ricaricate; un caricamento trattenuto con `page.route` e annullato; dieci andate e ritorno con la memoria GPU che torna ai valori iniziali.
  - Il motore resta all'oscuro di Palazzolo: zone, file e raggi arrivano da `app/`.
  - L'annullamento non richiede modifiche all'`AssetManager` né al loader.
- **Negative / costi accettati**
  - Un download annullato consuma comunque la sua banda. Con file da 8–16 KiB è irrilevante; con gli edifici (M3) va rivalutato.
  - Una zona alle spalle della camera resta caricata finché è entro il raggio. Va bene: il frustum culling di Three.js non la disegna comunque, e girarsi non provoca caricamenti.
  - Da molto lontano (oltre 1300 m) le zone lontane spariscono pur essendo dentro il piano *far* della camera (4 km). Oggi succede solo ai margini estremi della navigazione. Il rimedio previsto è un terreno a bassa risoluzione di tutto il territorio, sempre caricato (una forma di LOD), quando servirà.
  - I raggi sono un unico valore, non legato al livello di qualità.
- **Cosa ci farebbe rivedere la decisione**
  - Molte zone (centinaia): il controllo di tutte le scatole a ogni frame diventerebbe misurabile e servirebbe un indice spaziale, come la griglia di `GroundHeight`.
  - Layer pesanti per cui la banda di un download annullato conta (passare all'opzione A).
  - Telefoni che non reggono le zone entro 1100 m: raggi per livello di qualità (`QualityTier`).
