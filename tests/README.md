# `tests/`

| Cartella | Strumento | Cosa contiene |
|---|---|---|
| `unit/` | Vitest | Test unitari che non stanno accanto a un singolo modulo (es. regole ESLint di progetto). Gli altri unit test sono accanto al codice: `src/**/x.test.ts` |
| `e2e/` | Playwright | Flussi utente e controlli automatici di accessibilità (axe) sulla build di produzione |
| `visual/` | Playwright (in Docker) | Regressione visiva: screenshot confrontati con immagini di riferimento |
| `fixtures/` | — | Dati di prova condivisi tra TypeScript e Python (es. vettori di test delle coordinate) |

Strategia completa: [docs/testing.md](../docs/testing.md).
