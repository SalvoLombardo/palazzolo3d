# Palazzolo Acreide 3D

Esplorazione interattiva in 3D, direttamente nel browser e anche da smartphone, dei luoghi principali di **Palazzolo Acreide** (SR), parte del sito UNESCO *Città tardo barocche del Val di Noto*.

Il progetto nasce come prototipo da presentare a uno studio che collabora con il Comune ed è pensato come **primo incremento del prodotto finale**: stessa architettura, stessi standard di qualità, stessa pipeline.

**Primo perimetro**

1. Piazza del Popolo e Chiesa di San Sebastiano
2. Piazza San Paolo e Chiesa di San Paolo
3. Corso Vittorio Emanuele
4. *(fase successiva)* Teatro Greco di Akrai

## Stato attuale

🟡 **M0 — Fondamenta, in corso.** Ricerca e documentazione approvate; scaffold del progetto web completato (M0.2); prossimo passo: pipeline Python e CI (M0.3–M0.4). **Non c'è ancora codice applicativo.**

Vedi la [roadmap](docs/roadmap.md) e il [diario di sviluppo](docs/devlog/README.md).

## Stack

- **Three.js** + **TypeScript** (strict) per il motore 3D, indipendente dal framework
- **Astro** (su Vite) come guscio statico: pagine accessibili e multilingua (IT/EN)
- **Python** (uv) per la pipeline dei dati geografici: OpenStreetMap + DEM → glTF
- **Blender** + **glTF Transform** per i modelli dei monumenti (meshopt, KTX2)
- **Vitest**, **Playwright** (e2e, regressione visiva, axe), **pytest**, **Lighthouse CI**
- Hosting statico su CDN, nessun tracciamento

Motivazioni in [ADR-0001](docs/adr/0001-stack-tecnologico.md).

## Avvio

Requisiti: **Node.js 26 LTS** (versione esatta in [`.nvmrc`](.nvmrc), consigliato [nvm](https://github.com/nvm-sh/nvm)), **Docker** (per i test visivi). Python 3.14 con [uv](https://docs.astral.sh/uv/); da M4: Blender (solo per gli asset).

```bash
nvm use                           # seleziona la versione di Node del progetto
npm ci                            # installa le dipendenze dal lockfile (senza script di installazione)
npx playwright install chromium   # una tantum: browser per i test end-to-end

npm run dev                       # sito in sviluppo su http://localhost:4321/it/
npm run verify                    # tutti i controlli della CI, in locale
```

| Comando | Cosa fa |
|---|---|
| `npm run dev` | Server di sviluppo con ricaricamento automatico |
| `npm run build` / `npm run preview` | Build statica in `dist/` e anteprima locale |
| `npm run lint` / `npm run format` | ESLint (zero warning ammessi) / formattazione con Prettier |
| `npm run typecheck` | Controllo dei tipi di TypeScript e dei componenti Astro |
| `npm test` / `npm run test:coverage` | Unit test (Vitest), con copertura |
| `npm run test:e2e` | Build + test end-to-end e di accessibilità (Playwright + axe) |
| `npm run test:visual` | Regressione visiva in Docker (`test:visual:update` rigenera i riferimenti) |
| `npm run check:budgets` | Pesi di JS/CSS per pagina e di `dist/` entro `budgets.json` (dopo la build) |
| `npm run check:links` | Link relativi della documentazione Markdown |
| `npm run verify` | Formattazione, lint, tipi, unit con copertura, e2e, budget, link |

La CI (GitHub Actions) esegue gli stessi controlli più regressione visiva, Lighthouse e audit di sicurezza: vedi [docs/testing.md](docs/testing.md#ci). Per segnalare una vulnerabilità: [SECURITY.md](SECURITY.md).

## Documentazione

| Documento | Contenuto |
|---|---|
| [Visione](docs/vision.md) | Obiettivi, destinatari, casi d'uso, perimetro |
| [Architettura](docs/architecture.md) | Moduli, motore vs contenuti, diagrammi, evoluzione |
| [ADR](docs/adr/README.md) | Decisioni architetturali motivate |
| [Roadmap](docs/roadmap.md) | Milestone → tappe → sottotappe, con criteri e test |
| [Ricerca](docs/research/best-practices.md) | Best practice e fonti |
| [Pipeline dati](docs/data-pipeline.md) | OSM, DEM, riproducibilità, licenze |
| [Pipeline asset](docs/asset-pipeline.md) | Blender → GLB, segnaposto, budget |
| [Guida di stile](docs/art-direction.md) | Luce, palette, materiali e dettaglio della scena 3D |
| [Test](docs/testing.md) | Strategia e strumenti |
| [Sicurezza](docs/security.md) | Threat model, header, supply chain, privacy |
| [Prestazioni](docs/performance.md) | Budget e misure |
| [Accessibilità](docs/accessibility.md) | Requisiti WCAG/AgID e scelte |
| [Contribuire](docs/contributing.md) | Workflow Git, convenzioni, checklist di review |
| [Glossario 3D](docs/glossary-3d.md) | Concetti di grafica 3D per sviluppatori backend |
| [Diario](docs/devlog/README.md) | Progressi per milestone, con screenshot |
| [CHANGELOG](CHANGELOG.md) | Modifiche per versione |

## Dati e attribuzioni

Il progetto userà dati © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) e il DEM TINITALY 1.1 dell'INGV (CC BY 4.0). Il registro completo delle fonti è in [docs/data-pipeline.md](docs/data-pipeline.md#licenze-e-attribuzioni).

## Licenza

Copyright © 2026 Salvatore Lombardo e contributori.

| Cosa | Licenza |
|---|---|
| Codice sorgente | [EUPL-1.2](LICENSE) — *Licensed under the EUPL* |
| Contenuti originali (testi, immagini, modelli 3D realizzati per il progetto) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.it) |
| Dati derivati da OpenStreetMap | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |

Motivazioni in [ADR-0001](docs/adr/0001-stack-tecnologico.md#domande-aperte-risolte-al-checkpoint-del-2026-12-04).
