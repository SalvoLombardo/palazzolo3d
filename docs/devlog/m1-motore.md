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

## Concetti 3D introdotti

- [Render loop](../glossary-3d.md#render-loop): `requestAnimationFrame`, `dt`, rendering on demand.
- [Dispose](../glossary-3d.md#dispose): perché la memoria GPU va liberata a mano e in quale ordine.

## Prossimi passi

M1.2: creazione del `WebGLRenderer` (color management, tone mapping, pixel ratio limitato) e gestione del ridimensionamento.
