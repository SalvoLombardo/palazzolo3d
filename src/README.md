# `src/` — codice del sito e del motore

| Cartella | Ruolo | Può importare da |
|---|---|---|
| [`engine/`](engine/README.md) | Motore 3D, indipendente dal framework e dai contenuti | `three`, sé stesso |
| [`app/`](app/README.md) | Collante: traduce i contenuti nel formato del motore, gestisce l'overlay HTML | API pubblica del motore, `content/schema`, `i18n` |
| [`content/schema/`](content/schema/README.md) | Schemi Zod dei contenuti (contratti dati) | — |
| [`i18n/`](i18n/README.md) | Lingue supportate e stringhe dell'interfaccia | — |
| `pages/` | Rotte Astro (`/[lang]/…`): una cartella o un file per pagina | `app/`, `content/schema`, `i18n`, componenti |
| `components/` | Componenti Astro riusabili (HTML accessibile, nessun JS per default) | `i18n`, `content/schema` |
| `layouts/` | Struttura comune delle pagine | componenti, `i18n` |
| `styles/` | CSS globale | — |

I confini sono verificati dal lint (`eslint/module-boundaries.js`) e da un test (`tests/unit/eslint-rules.test.ts`). Dettagli: [architettura §4](../docs/architecture.md#4-strati-e-regole-di-dipendenza).

## Perché niente alias di percorso (`@engine/...`)

Si usano import relativi (`../engine`). Gli alias sono comodi ma vanno configurati in quattro posti (TypeScript, Vite/Astro, Vitest, ESLint) e rendono le regole di confine più fragili, perché lo stesso modulo si può importare con due nomi. Con una struttura poco profonda gli import relativi restano leggibili. Se la profondità crescesse, la scelta si può rivedere.
