# M1 — Motore di base (in corso)

## In sintesi

Il motore 3D prende forma: prima il nucleo che orchestra i sottosistemi, poi renderer, scena di prova, camera, input e caricamento degli asset. I riscontri visivi arriveranno con la scena di prova (M1.3).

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

## Concetti 3D introdotti

- [Render loop](../glossary-3d.md#render-loop): `requestAnimationFrame`, `dt`, rendering on demand.
- [Dispose](../glossary-3d.md#dispose): perché la memoria GPU va liberata a mano e in quale ordine.
- [Renderer](../glossary-3d.md#renderer), [spazio colore e tone mapping](../glossary-3d.md#spazio-colore-e-tone-mapping), [device pixel ratio](../glossary-3d.md#device-pixel-ratio), [camera](../glossary-3d.md#camera), [depth buffer](../glossary-3d.md#depth-buffer-e-z-fighting).

## Prossimi passi

M1.3: pagine Esplora (`/it/esplora/`, `/en/explore/`) con import dinamico del motore, scena di prova e primo test visivo.
