# M0 — Fondamenta (in corso)

## In sintesi

Prima tappa: ricerca e documentazione, prima di scrivere codice applicativo. Nessun riscontro visivo ancora: il primo screenshot arriverà con la pagina segnaposto (M0.2.1) e la CI verde (M0.4.1).

## Cosa è stato fatto

### 2026-12-04 — M0.1 Ricerca e documentazione iniziale

- Ricerca sulle best practice: [docs/research/best-practices.md](../research/best-practices.md).
- Documentazione iniziale: visione, architettura, roadmap, pipeline dati e asset, test, sicurezza, prestazioni, accessibilità, contributing, glossario.
- ADR proposti: 0001 (stack), 0002 (renderer), 0003 (coordinate), 0004 (contenuti), 0005 (hosting), 0006 (test).
- Repository inizializzato con il primo commit di documentazione.

### 2026-12-04 — M0.1.4 Checkpoint di revisione

- Approvati tutti gli ADR (0001–0006), licenza **EUPL-1.2** per il codice, repository **pubblico**: <https://github.com/SalvoLombardo/palazzolo3d>.
- Verificando le versioni per lo scaffold sono emerse due sorprese, annotate in ADR-0001:
  - **TypeScript 7** (il compilatore nativo) è uscito, ma `typescript-eslint` e `@astrojs/check` supportano solo fino alla 6.0: restiamo su TypeScript 6.0 finché l'ecosistema non si adegua.
  - `eslint-plugin-astro` richiede Node ≥ 24.16: Node fissato a **24.23** in `.nvmrc` (installato con nvm, senza toccare la versione predefinita del sistema).

## Cose emerse dalla ricerca che hanno cambiato il piano

- **Il prodotto non è solo una scena 3D**: accessibilità, i18n e SEO richiedono pagine HTML statiche per ogni luogo. Da qui la proposta di Astro come guscio, con il motore 3D indipendente.
- **GitHub Pages non basta**: non permette header HTTP di sicurezza personalizzati.
- **Licenze dei DEM**: TINITALY 1.1 è CC BY 4.0 (la v1.0 aveva vincoli non-profit); il DTM SITR a 2 m, molto migliore per le piazze, ha una licenza non esplicitata nel metadato: va verificata.
- **ODbL**: le geometrie degli edifici derivate da OSM verranno pubblicate sotto ODbL per prudenza.
- **CSP e WebAssembly**: i decoder di meshopt e KTX2 richiedono `'wasm-unsafe-eval'` (e probabilmente `worker-src blob:`) nella CSP.
- **Coordinate**: le coordinate UTM in `float32` farebbero tremare i vertici; serve un'origine locale.

## Decisioni

In attesa di revisione: [ADR-0001…0006](../adr/README.md).

## Prossimi passi

Checkpoint di revisione (M0.1.4), poi M0.2 (scaffold del progetto web).
