# CLAUDE.md — regole di lavoro per Palazzolo Acreide 3D

Esperienza web 3D (Three.js + TypeScript, guscio Astro statico, pipeline dati Python) dei luoghi di Palazzolo Acreide. Il proprietario è uno sviluppatore backend/cloud (Python, FastAPI, AWS), con TypeScript di base e nessuna esperienza di grafica 3D: **studia il codice mentre viene scritto**.

## Principi non negoziabili

1. **Il prototipo è il primo incremento del prodotto**: niente scorciatoie usa-e-getta; architettura, standard e pipeline da produzione.
2. **Niente "vibe coding"**: ogni scelta tecnica è motivata; le decisioni architetturali vanno in un ADR (`docs/adr/`, formato: contesto, opzioni, decisione, conseguenze).
3. **Autonomia**: procedi da solo milestone dopo milestone. Fermati a chiedere **solo** per decisioni bloccanti o difficili da invertire (framework, servizi a pagamento o account esterni, licenze, azioni verso l'esterno come creare repository remoti o deploy di produzione). Il resto lo decidi tu e lo registri in un ADR.
4. **Codice come materiale di studio**: commenti sul *perché*, non sul cosa. Ogni concetto di grafica 3D che compare (trasformazioni, scene graph, render loop, mesh/geometria/materiale, luci, ombre, camera, normali, UV, LOD, draw call, dispose…) ha un breve commento per uno sviluppatore backend e un rimando a `docs/glossary-3d.md` (aggiornalo con il file in cui compare). Niente quiz, esercizi o domande didattiche.
5. **Lingue**: codice, identificatori, nomi di file, messaggi di commit e titoli di PR in **inglese**; commenti, documentazione, ADR, devlog e descrizioni di PR in **italiano**.

## Architettura (sintesi — dettagli in `docs/architecture.md`)

- `src/engine/` = motore 3D: **non importa** da `app/`, `content/`, `pages/`, `i18n/`, `astro:*`. Riceve dati già validati tramite la sua API pubblica (`src/engine/index.ts`).
- `src/app/` = collante tra contenuti e motore; usa solo l'API pubblica del motore.
- `content/` = dati (JSON + Markdown) validati da schemi Zod in `src/content/schema/`; JSON Schema esportati in `schemas/` per la pipeline Python.
- Aggiungere un luogo = dati + asset, **mai** modifiche al motore.
- Monumenti: segnaposto procedurale finché non esiste il GLB in `public/models/<assetId>.glb`.
- Coordinate: UTM 33N (EPSG:32633) → scena locale in metri, X=Est, Y=su, Z=Sud (Nord = −Z) — ADR-0003.
- Renderer: `WebGLRenderer` creato **solo** in `src/engine/rendering/createRenderer.ts` — ADR-0002.

## Qualità

- **Ogni funzionalità ha i suoi test nella stessa PR**: Vitest (logica), Playwright (e2e + axe), regressione visiva Playwright **in Docker** (mai rigenerare le baseline fuori da Docker), pytest (pipeline). Vedi `docs/testing.md`.
- Ogni risorsa GPU/listener/timer ha un proprietario che chiama `dispose()`; test di memoria per carico/scarico.
- Budget di prestazioni in `docs/performance.md`, verificati in CI.
- Sicurezza (`docs/security.md`): niente segreti nel repo; niente `innerHTML` con dati non costanti; nessuna risorsa di terze parti; CSP restrittiva; Actions fissate a SHA con permessi minimi; dipendenze minime e motivate.
- Accessibilità (`docs/accessibility.md`): WCAG 2.1 AA (+ criteri 2.2), pagine non-3D equivalenti, scena utilizzabile da tastiera, `prefers-reduced-motion`.
- Privacy: nessun tracciamento, nessun cookie.
- Licenze: solo dati/asset con licenza compatibile con uso pubblico e commerciale; ogni attribuzione registrata (`docs/data-pipeline.md#licenze-e-attribuzioni`).

## Workflow

- Roadmap in `docs/roadmap.md`: milestone → tappe → sottotappe. **Un branch per tappa** (`feat/m1-4-camera-controls`), PR verso `main`, merge commit (no squash).
- **Commit piccoli e frequenti**, Conventional Commits con scope (`feat(engine): …`).
- Prima di ogni merge: `npm run verify` verde + **self-review** con la checklist di `docs/contributing.md`, riportata nella PR.
- A ogni passo aggiorna la documentazione toccata (roadmap con spunte, architettura, glossario, CHANGELOG `Unreleased`).
- A fine milestone: tag semver (`v0.N.0`), CHANGELOG, voce in `docs/devlog/` con screenshot di riferimento.
- Commit/push solo nel flusso concordato; non creare remote, servizi o deploy di produzione senza approvazione esplicita.

## Comandi

`nvm use` · `npm run dev` · `npm test` · `npm run test:e2e` · `npm run test:visual` (Docker) · `npm run lint` · `npm run typecheck` · `npm run verify` · in `pipeline/`: `uv run pytest`, `uv run ruff check . ../blender`, `uv run mypy palazzolo_pipeline tests ../blender/scripts`, `uv run palazzolo-pipeline …` · `npm run check:budgets` · `npm run check:links` · `npm run schema:export` (dopo aver modificato uno schema Zod) · `npm run content:check` (contenuti in `content/`, da M4.1) · `npm run assets:build` (export di Blender → `public/models/`, da M4.4; Docker per le texture)
