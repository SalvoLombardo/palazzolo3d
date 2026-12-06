# ADR-0007: Controlli della camera: OrbitControls di Three.js e transizioni proprie

- **Stato:** Accettato (2026-12-04)
- **Data:** 2026-12-04
- **Decisori:** sviluppo (decisione non bloccante secondo le regole del progetto: nessuna licenza nuova, nessun servizio, facilmente sostituibile dietro il modulo `camera/`)
- **Collegati:** [architettura §9](../architecture.md#9-navigazione-e-input), [accessibilità](../accessibility.md), [ADR-0001](0001-stack-tecnologico.md), [roadmap M1.4–M1.5](../roadmap.md)

## Contesto

Il prototipo naviga in **orbita attorno al luogo** (architettura §9): con un dito si ruota, con due dita si fa zoom e pan, su desktop si usano mouse e rotella. Servono inoltre:

- **vincoli**: distanza minima e massima, niente camera sotto il suolo, bersaglio dentro l'area del luogo;
- **transizioni animate** tra *bookmark* (M1.4.3), con taglio netto se l'utente ha `prefers-reduced-motion`;
- un'**API programmatica**, perché la tastiera (M1.5) e i pulsanti dell'interfaccia muovano la camera con le stesse regole dei gesti;
- integrazione con il **rendering on demand**: i controlli devono dire al `RenderLoop` quando stanno ancora muovendo la camera (inerzia), e poi fermarsi;
- **dispose** completo dei listener sul canvas.

Vincoli del progetto: dipendenze minime e motivate, licenze compatibili, codice leggibile da chi studia.

## Opzioni considerate

1. **`OrbitControls` / `MapControls` di Three.js** (`three/addons/controls/`): nel pacchetto `three` che usiamo già (MIT), quindi stessa versione e stessi aggiornamenti. Copre mouse, touch, rotella, inerzia (`enableDamping`), limiti di distanza e di angolo polare. Dalla r187 ha metodi pubblici per rotazione, pan e zoom programmatici (`rotateLeft`, `rotateUp`, `pan`, `dollyIn`/`dollyOut`) e `update(dt)`, che restituisce se la camera è cambiata.
   - Pro: nessuna dipendenza nuova; è il riferimento della documentazione di Three.js, quindi il più facile da studiare; circa 6 KB compressi.
   - Contro: niente transizioni animate né limite sul bersaglio già pronti. Vanno scritti da noi: sono poche funzioni pure, testabili.
2. **`camera-controls`** (yomotsu, MIT, v3.1.2, *peer dependency* `three >= 0.126`): transizioni animate integrate (`setLookAt(…, true)`), limite del bersaglio (`setBoundary`), `fitToBox`, configurazione fine dei gesti touch.
   - Pro: funzioni pronte per M1.4.3, molto diffuso.
   - Contro: dipendenza in più, mantenuta da una sola persona e con un ciclo di rilascio separato da quello di Three.js; più peso (circa 20 KB compressi); un'API in più da imparare. Le transizioni integrate andrebbero comunque avvolte per gestire reduced motion e i test deterministici.
3. **Controlli scritti da zero**: massimo controllo, ma riscriverebbe la gestione dei gesti (pinch, pan a due dita, eventi pointer su tutti i browser), che è proprio la parte più delicata e meglio collaudata delle opzioni 1 e 2.

## Decisione

**`OrbitControls` da `three/addons`**, avvolto in un sottosistema del motore (`camera/`). Il sottosistema:

- configura i vincoli: distanza, angolo polare massimo sotto l'orizzonte, bersaglio limitato a un box;
- traduce `update(dt)` dei controlli nel valore "sto ancora animando" del `RenderLoop`;
- espone un'API di azioni (`orbit`, `pan`, `zoom`, `goTo(bookmark)`) usata da tastiera e interfaccia.

Le **transizioni tra bookmark** sono un modulo nostro di funzioni pure (interpolazione di posizione e bersaglio con easing), con durata 0 quando `prefers-reduced-motion` è attivo o in modalità deterministica.

## Attuazione: camera e terreno (M2.4.2)

L'angolo polare massimo tiene la camera sopra il piano del bersaglio, ma sul terreno vero i pendii intorno possono essere più alti del bersaglio. Dopo ogni `controls.update()`, e prima del disegno, `CameraControlsSubsystem` chiede la quota del suolo sotto la camera (`GroundHeight`, alimentata dal layer del terreno) e, se serve, alza la camera in verticale fino a 2 m sopra il suolo, rivolgendola di nuovo al bersaglio. Il bersaglio non cambia: si continua a girare attorno allo stesso punto, solo un po' più dall'alto. Non si è usato il raycasting di Three.js perché a ogni frame proverebbe tutti i triangoli della scena; la griglia uniforme ne guarda solo pochi.

## Conseguenze

- Positive:
  - nessuna dipendenza nuova; i controlli si aggiornano insieme a Three.js e sono coperti dalla stessa licenza;
  - le parti nostre (vincoli, transizioni, mappatura delle azioni) sono piccole e testate con Vitest, senza browser.
- Negative / costi accettati:
  - scriviamo transizioni e limite del bersaglio, circa un centinaio di righe con i test;
  - `OrbitControls` è codice di esempio di Three.js: le sue API possono cambiare tra le release. Il rischio è contenuto perché la versione di `three` è fissata e ogni aggiornamento passa dalla CI (e2e dei gesti).
- Limite noto: "mai sotto il suolo" oggi è garantito da bersaglio a terra (quota 0, pan parallelo al suolo) più angolo polare massimo sotto 90°. Con il terreno vero (DEM, da M2) e le piazze in pendenza servirà un vincolo sulla quota del terreno sotto la camera (raycast o campionamento del DEM), da aggiungere nel sottosistema senza cambiare libreria.
- Cosa ci farebbe rivedere la decisione:
  - se la passeggiata a livello strada (prodotto completo) richiedesse controlli in prima persona con collisioni: si valuterà un sottosistema dedicato, non una modifica di questo;
  - se i gesti touch di `OrbitControls` risultassero inadeguati nei test su dispositivi reali (M1.4.2): in quel caso `camera-controls` è il primo candidato, dietro la stessa API di azioni.
