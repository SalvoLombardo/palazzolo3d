# ADR-0016: Layer delle zone nel motore: tipi di trattamento, caricamento in parallelo, polygon offset sulle superfici drappeggiate

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza nuova, nessun servizio)
- **Collegati:** [roadmap M3.6](../roadmap.md), [architettura](../architecture.md), [ADR-0008](0008-caricamento-degli-asset.md), [ADR-0012](0012-streaming-delle-zone.md), [ADR-0014](0014-compressione-dei-glb-del-mondo.md), [ADR-0015](0015-strade-drappeggiate.md)

## Contesto

Fino a M3.5 il `ZoneManager` conosceva un solo file per zona, il terreno (ADR-0012). Il manifest del mondo ha ora tre layer: `terrain`, `buildings` e `roads`, gli ultimi due facoltativi. La roadmap (M3.6.1) chiede di metterli in scena, con test visivi alle inquadrature di riferimento e un E2E sulle draw call.

Vincoli:

- **Confine del motore.** Il motore non importa da `app/` né dal formato del manifest, e "aggiungere un luogo = dati + asset, mai modifiche al motore" (architecture.md). Il motore non deve quindi conoscere i nomi `buildings` o `roads`.
- **GLB quantizzati.** Edifici e strade sono quantizzati (ADR-0014): il nodo porta la scala 0,01 e la traslazione che riportano gli interi in metri. Mettere in scena la sola geometria li disegnerebbe cento volte più grandi.
- **Seconda difesa contro lo z-fighting.** La pipeline alza le strade di 0,2 m sopra i triangoli del terreno (ADR-0015). ADR-0015 prevede, come seconda difesa, il `polygonOffset` sul materiale delle strade.
- **Risorse condivise.** I materiali della cache appartengono all'`AssetManager`, con il reference counting (ADR-0008), e sono condivisi da tutte le copie di un modello.

## Opzioni considerate

**Come il motore distingue i layer**

1. **Un tipo per contenuto** (`'buildings' | 'roads'`) nel motore.
   - Contro: ogni nuovo genere di dato (arredi, vegetazione) cambierebbe il motore.
2. **Un tipo per trattamento grafico** (scelta): `terrain` (registra la quota del suolo), `solid` (disegnato così com'è), `draped` (superficie posata su un'altra). `app/` traduce i nomi del manifest in trattamenti.
   - Pro: il motore resta generico; un layer nuovo con un trattamento esistente è una riga in `app/`.

**Caricamento dei file di una zona**

1. **In sequenza**, prima il terreno.
   - Contro: tre attese di rete in fila per ogni zona.
2. **In parallelo, la zona compare intera** (scelta, `Promise.allSettled`).
   - Pro: un'attesa sola. Nessuna zona a metà (edifici sospesi nel vuoto senza terreno).
   - Pro: `allSettled` aspetta anche i file che arrivano dopo un errore, così ogni handle ottenuto viene restituito.
   - Contro: un layer guasto fa fallire tutta la zona. È voluto: il caso è un errore di build, che gli E2E intercettano.

**Polygon offset**

1. **Modificare il materiale della cache.**
   - Contro: il materiale è condiviso e appartiene all'`AssetManager`. Modificarlo cambierebbe ogni copia, anche un uso futuro non drappeggiato.
2. **Una copia del materiale per layer, posseduta e liberata dal layer** (scelta).
   - Pro: la cache resta intatta.
   - Pro: il `polygonOffset` è uno stato del rasterizzatore, non una variante dello shader, quindi la copia riusa lo stesso programma GPU.
   - Contro: un oggetto materiale in più per zona, trascurabile.

## Decisione

- **API del motore** (`src/engine/world/ZoneManager.ts`):
  - `WorldZone.layers: ZoneLayerSource[]`, in ordine di disegno;
  - `ZoneLayerSource = { kind: 'terrain' | 'solid' | 'draped', name, url }`.
- **Messa in scena** (`src/engine/world/modelLayers.ts`, `terrainLayer.ts`):
  - si aggiunge sempre la copia dell'intero modello, nodi compresi, così la scala della quantizzazione è conservata;
  - `placeDraped` clona ogni materiale e lo sposta verso la camera con `polygonOffset` (factor −1, units −4); le copie sono liberate dal `dispose()` del layer, le geometrie restano della cache.
- **Caricamento.** I file di una zona si scaricano in parallelo e la zona va in scena solo quando sono arrivati tutti. In caso di errore, annullamento o chiusura, ogni handle arrivato viene restituito.
- **Traduzione in `app/`** (`src/app/explore/scenes.ts`, `LAYER_KINDS`): `terrain` → `terrain`, `roads` → `draped`, `buildings` → `solid`. L'ordine di disegno è terreno, strade, edifici; i layer che una zona non ha si saltano.

## Conseguenze

- **Rendering.** Ogni zona costa 3 draw call. Alla vista d'insieme, con le tre zone in scena, il frame ha 9 draw call e 14 086 triangoli: il budget è di 100 draw call e 300 000 triangoli, verificato in E2E.
- **Test.**
  - Vitest: copia del modello con la scala 0,01; polygon offset solo sulla copia; dispose delle sole copie; zone con più layer (in scena solo a file tutti arrivati, errore di un layer, scaricamento che restituisce ogni file).
  - E2E: ogni file di ogni layer scaricato una sola volta e disegnato (draw call e triangoli uguali al manifest); budget alle inquadrature di riferimento; ciclo di memoria con tutti i layer.
  - Test visivi in Docker: vista d'insieme e vista verso nord con edifici e strade, senza z-fighting.
- **Limiti noti.**
  - Gli edifici assegnati a una zona per baricentro sporgono dal suo terreno ai bordi (ADR-0013).
  - Le piazze non sono ancora nel layer delle strade (ADR-0015).
- **Da rivedere se:** un layer dovrà caricarsi in modo progressivo (per esempio arredi a bassa priorità dopo il resto). Servirebbe un'opzione per layer facoltativi che non fanno fallire la zona.
