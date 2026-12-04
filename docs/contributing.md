# Contribuire

> Regole di lavoro valide per chiunque contribuisca (persone o assistenti AI). La versione sintetica per le sessioni di Claude è in [`CLAUDE.md`](../CLAUDE.md).

## Lingue

| Cosa | Lingua |
|---|---|
| Codice, identificatori, nomi di file, messaggi di commit, titoli delle PR | **Inglese** |
| Commenti nel codice, documentazione, descrizioni delle PR, devlog, ADR | **Italiano** |

## Workflow Git

- `main` è sempre rilasciabile e protetto: niente push diretti, merge solo tramite PR con CI verde.
- **Un branch per tappa** della [roadmap](roadmap.md): `<tipo>/m<milestone>-<tappa>-<descrizione>`, es. `feat/m1-4-camera-controls`, `chore/m0-4-ci`.
- **Commit piccoli e frequenti**: una sottotappa = uno o pochi commit. Ogni commit compila e passa i test.
- **Conventional Commits**: `tipo(scope): descrizione all'imperativo in inglese`.
  - Tipi: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `style`, `build`, `ci`, `chore`, `revert`.
  - Scope: `engine`, `app`, `content`, `i18n`, `pipeline`, `assets`, `blender`, `site`, `ci`, `deps`, `docs`.
  - Esempi: `feat(engine): add reference-counted asset cache`, `test(pipeline): cover buildings with inner courtyards`, `docs(adr): accept ADR-0003 coordinate system`.
  - Breaking change: `!` dopo lo scope e una nota `BREAKING CHANGE:` nel corpo.
- **Merge**: *merge commit* (`--no-ff`) per preservare sia i commit piccoli sia il confine della tappa; niente squash (si perderebbe la storia di studio), niente force-push su branch condivisi.
- **Release**: a fine milestone tag semver annotato (`v0.N.0`), CHANGELOG aggiornato (sezione `Unreleased` → versione), voce nel devlog.

## Pull request

Ogni PR contiene:

1. Titolo in Conventional Commits (inglese).
2. Descrizione in italiano: cosa e **perché**, sottotappe completate (link alla roadmap), decisioni prese (con ADR se architetturali), screenshot/video per le modifiche visive.
3. Test aggiunti/aggiornati.
4. Documentazione aggiornata (roadmap con le spunte, glossario se compaiono nuovi concetti 3D, CHANGELOG in `Unreleased`).
5. La checklist di self-review compilata (sotto).

## Convenzioni di codice

### TypeScript

- `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`; niente `any` (usare `unknown` e restringere); niente `!` di non-null assertion senza commento che giustifichi.
- Moduli ES, un concetto per file, export nominati (niente `export default` tranne dove un framework lo richiede).
- Nomi: `PascalCase` per classi/tipi, `camelCase` per funzioni/variabili, `SCREAMING_SNAKE_CASE` per costanti di configurazione; file in `camelCase.ts` per moduli e `PascalCase.ts` per classi principali.
- Funzioni pure dove possibile (facili da testare); effetti collaterali (DOM, GPU, rete) confinati e iniettati.
- Ogni classe che possiede risorse GPU, listener o timer implementa `dispose()` idempotente.
- Unità di misura nei nomi quando ambigue: `distanceM`, `headingDeg`, `durationMs`.
- Rispettare i confini tra moduli ([architettura §4](architecture.md#4-strati-e-regole-di-dipendenza)).

### Python

- Python 3.14, type hints ovunque, `mypy --strict` pulito, `ruff` per lint e formattazione.
- Funzioni pure per la logica geometrica; I/O ai bordi (comandi CLI).
- `pathlib` per i percorsi, nessun percorso assoluto, configurazione da file TOML.
- Docstring in italiano sul perché e sulle unità/sistemi di riferimento.

### Commenti

- Spiegano il **perché**, non il cosa (il cosa lo dice il codice).
- Quando compare un concetto di grafica 3D, un breve commento per uno sviluppatore backend e un rimando al glossario, es.:

  ```ts
  // Uniamo tutti gli edifici della zona in un'unica geometria: ogni mesh separata
  // costerebbe una draw call (come una query in più al database: il problema N+1
  // della GPU). Vedi docs/glossary-3d.md#draw-call
  ```

- Niente codice commentato lasciato nel repository; niente `TODO` senza riferimento a una sottotappa o issue (`// TODO(M5.3): …`).

### Contenuti

- Seguono gli schemi ([ADR-0004](adr/0004-contenuti-data-driven-validati-da-schema.md)); `npm run content:check` deve passare.
- Ogni fonte di dati o asset esterno registrata con licenza e attribuzione.

## Checklist di self-review

Da copiare nella descrizione della PR e compilare onestamente. Una voce non applicabile si marca `n/a` con il motivo.

**Correttezza**
- [ ] Il codice fa ciò che la sottotappa richiede; i criteri di completamento della roadmap sono verificati.
- [ ] Casi limite considerati (input vuoti, errori di rete, WebGL assente, contenuti mancanti).
- [ ] Nessun errore o warning in console.

**Test**
- [ ] Test nuovi o aggiornati per ogni comportamento introdotto; falliscono senza la modifica.
- [ ] `npm run verify` (e `uv run pytest` se tocca la pipeline) verde in locale.
- [ ] Riferimenti visivi aggiornati solo se il cambiamento è voluto, con prima/dopo nella PR.

**Risorse 3D**
- [ ] Ogni geometria, materiale, texture, render target creato ha un proprietario che ne chiama `dispose()`.
- [ ] Listener, timer, observer rimossi al `dispose()`.
- [ ] Test di memoria verde se si toccano caricamento/scaricamento.

**Prestazioni**
- [ ] Budget rispettati (`npm run check:budgets`); draw call e triangoli invariati o motivati.
- [ ] Nessun lavoro costoso nel render loop (allocazioni per frame, ricerche lineari, `new Vector3()` a ogni frame).
- [ ] Nuove dipendenze: peso misurato e giustificato.

**Sicurezza**
- [ ] Nessun segreto, token o dato personale nel diff.
- [ ] Nessun `innerHTML`/`insertAdjacentHTML` con dati non costanti; contenuti validati.
- [ ] Nessuna risorsa di terze parti aggiunta; CSP invariata o modifica motivata.
- [ ] Nuove dipendenze: licenza compatibile, manutenzione attiva, `npm audit`/`pip-audit` puliti.
- [ ] GitHub Actions nuove o modificate fissate a SHA e con permessi minimi.

**Accessibilità**
- [ ] Utilizzabile da tastiera, focus visibile, etichette e ruoli corretti.
- [ ] axe pulito; `prefers-reduced-motion` rispettato; contrasti verificati.
- [ ] Testi alternativi per le immagini; stringhe UI tradotte in tutte le lingue.

**Documentazione**
- [ ] Commenti sul perché; concetti 3D spiegati con rimando al glossario.
- [ ] Glossario, architettura, roadmap (spunte), CHANGELOG (`Unreleased`) aggiornati.
- [ ] ADR scritto se è stata presa una decisione architetturale.
- [ ] Attribuzioni aggiornate per nuovi dati/asset.
