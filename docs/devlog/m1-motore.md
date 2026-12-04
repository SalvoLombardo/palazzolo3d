# M1 — Motore di base (in corso)

## In sintesi

Il motore 3D prende forma: prima il nucleo che orchestra i sottosistemi, poi renderer, scena di prova, camera, input e caricamento degli asset. Da M1.3 c'è anche qualcosa da vedere: la scena di prova nella pagina Esplora.

## Cosa è stato fatto

### 2026-12-04 — M1.1 Nucleo del motore

- **`Subsystem` e `SubsystemGroup`**: ogni parte del motore ha lo stesso ciclo di vita (`init` → `update(dt)` → `dispose`). L'inizializzazione segue l'ordine di registrazione e la distruzione l'ordine inverso, come i context manager annidati in Python. Se un `init` fallisce, o l'utente lascia la pagina durante il caricamento, tutto ciò che era già stato allocato viene liberato: sulla GPU non restano risorse orfane.
- **`EventBus` tipizzato**: publish/subscribe in-process. Il compilatore verifica nomi degli eventi e payload; ogni iscrizione restituisce la funzione per annullarla, e un test verifica che dopo il `dispose` non resti alcun listener.
- **`RenderLoop` con rendering on demand**: si ridisegna solo se un sottosistema sta animando o se qualcuno ha chiamato `invalidate()`. Con la scena ferma la GPU riposa, e su un telefono questo conta molto per la batteria. Si ferma anche a pagina nascosta, e il `dt` è limitato per evitare salti dopo una pausa.
- **`Engine`**: unisce i tre pezzi ed è l'unica classe esportata, insieme ai tipi, dall'API pubblica del motore.
- Le API del browser (`requestAnimationFrame`, `document.visibilityState`) sono iniettate come interfacce: 33 test unitari fanno avanzare il tempo frame per frame senza browser. Copertura di `engine/core` oltre il 95% delle righe.

### 2026-12-04 — M1.2 Renderer e ridimensionamento

- **`createRenderer`** è l'unico punto in cui nasce il `WebGLRenderer` (ADR-0002). Uscita in sRGB e tone mapping **Neutral**, scelto perché altera il meno possibile il colore dei materiali.
- **Livelli di qualità** (`low` / `medium` / `high`): limitano il pixel ratio a 1 / 1,5 / 2 e attivano l'antialiasing solo dal livello medio. Un telefono con DPR 3 al livello medio disegna 4 volte meno pixel che a piena densità.
- **Ridimensionamento**: un `ResizeObserver` sul canvas aggiorna i pixel interni del renderer (non lo stile: niente stili inline, come vuole la CSP) e l'aspetto della camera, poi chiede un frame. Dimensioni nulle (canvas nascosto) e ripetizioni vengono ignorate.
- **Camera** con FOV 50°, near 0,5 m e far 4000 m, ognuno motivato nel codice: il rapporto far/near moderato protegge la precisione del depth buffer.
- L'`Engine` ora parte da un canvas: `new Engine({ canvas })`. Le dipendenze dal browser (frame, visibilità, dimensioni, DPR, creazione del renderer) sono raccolte in `EnginePlatform`, così i test le sostituiscono e verificano tutto in Node, senza GPU (148 test).
- Il test e2e del ridimensionamento nel browser vero arriva con la pagina Esplora (M1.3), la prima che usa il motore.

### 2026-12-04 — M1.3 Scena di prova e pagina "Esplora"

- **Pagine `/it/esplora/` e `/en/explore/`**, con slug tradotti presi da un'unica tabella (`src/i18n/routes.ts`): il compilatore pretende un percorso per ogni lingua. La home ha un link all'anteprima.
- **Il motore si scarica solo lì**: il JavaScript iniziale della pagina è un "guscio" di 1,5 KiB che controlla WebGL2 e poi scarica il viewer con un import dinamico (motore + Three.js: 130 KiB compressi, budget 250). La home non scarica JavaScript. Lo script dei budget ora fallisce se Three.js compare nel JavaScript iniziale di una pagina qualunque.
- **Sessione della vista** (`src/app/explore/session.ts`): se l'utente lascia la pagina mentre il motore si scarica o si avvia, il viewer arrivato in ritardo viene liberato e la pagina non dice "pronto". Su `pagehide` il motore viene liberato e su `pageshow` da bfcache ricreato. Senza WebGL2 compare un messaggio con il link alla home e il motore non viene scaricato.
- **Scena di prova** (`src/engine/world/testScene.ts`): piano, luce emisferica, sole, un blocco, una colonna, una cupola e un cono rosso **a nord** (−Z, ADR-0003), utile per accorgersi a colpo d'occhio di un errore di orientamento. È un sottosistema come gli altri: aggiunge il suo sottoalbero e alla chiusura libera geometrie e materiali.
- **Engine**: i sottosistemi aggiuntivi diventano *factory* che ricevono scena, camera e `invalidate()`; nuovo evento `rendered`; opzione `deterministic` (tempo congelato, DPR 1) per i test.
- **Modalità test `?test`**: scena deterministica e una sonda di sola lettura (`window.__palazzolo3dTest`), in un chunk separato che i visitatori non scaricano mai. Gli e2e la usano per verificare che, al cambio di viewport, canvas e aspetto della camera si aggiornino (il test spostato da M1.2).
- **Primo test visivo della scena** (WebGL via SwiftShader nel container Docker). La tolleranza è stata tarata a **zero pixel diversi**: 12 esecuzioni ripetute sono identiche, mentre la vecchia tolleranza dello 0,1% lasciava passare sia una riga di testo nuova nella home sia lo spostamento di 1 m del cono (341 pixel diversi). Il test che lo dimostrava è stato fatto a mano, spostando il cono e verificando che il test fallisse.

![Scena di prova di M1.3 (immagine di riferimento del test visivo)](img/m1/test-scene.png)

**Imparato**: TypeScript considera ancora valido un controllo su `this.closed` fatto *prima* di un `await`, ma nel frattempo `close()` può essere stato chiamato: in `session.ts` lo stato si rilegge con un metodo dopo ogni attesa. E una tolleranza "piccola" in percentuale non è piccola su un'immagine grande: va scelta guardando cosa lascia passare, non a sentimento.

## Concetti 3D introdotti

- [Render loop](../glossary-3d.md#render-loop): `requestAnimationFrame`, `dt`, rendering on demand.
- [Dispose](../glossary-3d.md#dispose): perché la memoria GPU va liberata a mano e in quale ordine.
- [Scene graph](../glossary-3d.md#scene-graph), [trasformazioni](../glossary-3d.md#trasformazioni), [mesh, geometria, materiale](../glossary-3d.md#mesh-geometria-materiale), [luci](../glossary-3d.md#luci), [materiali PBR](../glossary-3d.md#materiali-pbr): la scena di prova (M1.3).
- [Renderer](../glossary-3d.md#renderer), [spazio colore e tone mapping](../glossary-3d.md#spazio-colore-e-tone-mapping), [device pixel ratio](../glossary-3d.md#device-pixel-ratio), [camera](../glossary-3d.md#camera), [depth buffer](../glossary-3d.md#depth-buffer-e-z-fighting).

## Prossimi passi

M1.4: ADR-0007 sulla libreria dei controlli della camera, poi orbita con vincoli su desktop e touch, bookmark e transizioni (taglio netto con `prefers-reduced-motion`).
