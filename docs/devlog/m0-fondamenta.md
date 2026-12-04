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
  - Node: avevo indicato la 24 come LTS, ma a dicembre 2026 la LTS attiva è la **26** (la 24 è in manutenzione). Me ne sono accorto perché l’immagine Docker di Playwright usa Node 26 e `engine-strict` ha bloccato l’installazione. Node fissato a **26.14** in `.nvmrc` (installato con nvm, senza toccare la versione predefinita del sistema).

### 2026-12-04 — M0.2 Progetto web

- **Astro 7** con output statico e rotte per lingua (`/it/`, `/en/`); la radice porta a `/it/`.
- Lingue definite in un solo punto (`src/i18n/locales.ts`), usato anche dalla configurazione di Astro. Dizionari dell'interfaccia controllati dal compilatore: se manca una traduzione inglese, la build fallisce.
- **ESLint** con le regole di progetto: confini tra motore, applicazione e pagine; divieto di `innerHTML` e simili. Un test verifica che queste regole scattino davvero, perché una regola d'architettura non testata rischia di smettere di funzionare senza che nessuno se ne accorga.
- **Vitest** (33 test), **Playwright** (e2e su desktop e smartphone emulato, axe senza violazioni), **regressione visiva in Docker**.
- Problemi incontrati:
  - `eslint-plugin-jsx-a11y` non supporta ancora ESLint 10: usato il fork ufficiale della community `eslint-plugin-jsx-a11y-x`, che `eslint-plugin-astro` riconosce;
  - il parser di Astro per ESLint non supporta il "project service" di typescript-eslint e nei template non conosce i tipi degli elementi JSX: nei `.astro` disattivate le sole regole `no-unsafe-*` (la logica va nei `.ts`);
  - Node 24 → 26 (vedi sopra).

Primo riscontro visivo, generato dal test di regressione nel container Docker:

![Home provvisoria in italiano](img/m0/home-it.png)

### 2026-12-04 — M0.3 Progetto Python della pipeline

- Progetto `pipeline/` gestito da **uv** con **Python 3.14** (non 3.13 come previsto: motivazione in ADR-0001). Ancora nessuna dipendenza di runtime: le librerie geografiche entreranno in M2, ciascuna motivata.
- Configurazione in TOML (`tomllib` della libreria standard), convalidata al caricamento: il sistema di coordinate non è un parametro libero (ADR-0003), le zone devono avere identificativi validi e unici.
- CLI con `argparse` e codici di uscita espliciti; i comandi esistono e dicono in quale milestone arriverà la loro logica.
- 22 test pytest; ruff (anche regole di sicurezza `S`), mypy strict, pip-audit puliti.

### 2026-12-04 — M0.4 CI e sicurezza della supply chain

- **Header di sicurezza** in `public/_headers`. Per verificarli senza aspettare l'hosting ho scritto un piccolo server Node (`scripts/serve-dist.ts`, nessuna dipendenza) che serve la build applicando le stesse regole; i test e2e controllano gli header e che la CSP blocchi davvero uno script inline iniettato. Un vecchio server rimasto acceso sulla porta 4321 veniva riutilizzato da Playwright e falsava i test: ora i test usano la porta 4329 e non riutilizzano server esistenti.
- **Budget** (`budgets.json`): oggi le pagine caricano 0 KiB di JavaScript e 0,7 KiB di CSS compresso. Lo script fallisce anche se nella build compaiono script o stili inline, che la CSP bloccherebbe.
- **Link della documentazione** controllati automaticamente (33 file, nessun link rotto).
- **CI** in cinque job paralleli. Il job e2e gira su un runner **arm64** dentro l'immagine Docker di Playwright fissata per digest: le immagini di riferimento visive sono state generate in Docker su Apple Silicon (arm64), e la stessa architettura garantisce pixel identici.
- **Supply chain**: Actions fissate a SHA (verificato anche da un test), zizmor senza segnalazioni, Dependabot con cooldown di 7 giorni. Verificato in un progetto di prova che una dipendenza vulnerabile fa fallire `npm audit --audit-level=high`.
- Un test di coerenza segnala le configurazioni che devono restare allineate a mano: versione dell'immagine Playwright e della libreria, template della PR e checklist di `contributing.md`, `.nvmrc` ed `engines`.
- CI verde al primo tentativo sulla PR #4 (circa 45 secondi per il job più lento).
- **Impostazioni del repository** (M0.4.6) applicate con `gh api`: secret scanning e push protection, Dependabot alerts, segnalazione privata delle vulnerabilità, token dei workflow in sola lettura, pinning obbligatorio delle Actions. Su `main` ora si arriva solo tramite PR con i cinque job verdi. Il ruleset è salvato nel repository e un test controlla che i controlli richiesti coincidano con i nomi dei job: rinominare un job senza aggiornarlo bloccherebbe ogni PR. Senza approvazioni obbligatorie: GitHub non permette di approvare le proprie PR.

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
