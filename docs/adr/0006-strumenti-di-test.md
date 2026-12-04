# ADR-0006: Strumenti di test

- **Stato:** Accettato (2026-12-04)
- **Data:** 2026-12-04
- **Collegati:** [testing.md](../testing.md), [ricerca §12](../research/best-practices.md#12-test-inclusa-la-regressione-visiva-di-webgl)

## Contesto

Servono test a più livelli: logica pura (coordinate, validazione), integrazione del motore (caricamento, dispose), flussi utente, aspetto grafico, accessibilità, prestazioni, pipeline Python. Il rendering WebGL rende i test visivi sensibili all'ambiente (GPU, driver, OS).

## Opzioni considerate

- **Unit TS**: Vitest (nativo Vite, API simile a Jest, veloce) vs Jest (configurazione ESM/TS più faticosa). → **Vitest**.
- **E2E**: Playwright (multi-browser, screenshot nativi, emulazione mobile, immagine Docker ufficiale) vs Cypress (WebGL e multi-tab meno comodi). → **Playwright**.
- **Regressione visiva**: Playwright `toHaveScreenshot()` in Docker vs servizi esterni (Argos, Percy, Chromatic: comodi ma a pagamento oltre una soglia e invio di screenshot a terzi). → **Playwright in Docker**, eventualmente Argos in futuro.
- **Accessibilità automatica**: `@axe-core/playwright`. → **sì**.
- **Prestazioni/qualità pagina**: Lighthouse CI. → **sì**, su build statica.
- **Python**: pytest (+ `hypothesis` per proprietà come andata/ritorno delle proiezioni). → **pytest**.

## Decisione

Vitest, Playwright (e2e + visivo + axe) eseguito nell'immagine Docker ufficiale di Playwright con Chromium su **SwiftShader** per determinismo, pytest, Lighthouse CI. Dettagli operativi in [testing.md](../testing.md).

## Conseguenze

- Le immagini di riferimento si aggiornano **solo** tramite lo script Docker (`npm run test:visual:update`), mai dal Mac direttamente: altrimenti differirebbero da quelle della CI.
- SwiftShader è lento: le scene di test devono essere piccole e i test visivi limitati a poche inquadrature significative (una manciata per luogo).
- Le prestazioni reali (FPS) **non** si misurano in CI (nessuna GPU reale): si misurano su dispositivi con un protocollo manuale documentato in [performance.md](../performance.md); in CI si verificano solo grandezze deterministiche (peso, draw call, triangoli, memoria GPU).
