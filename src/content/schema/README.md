# `src/content/schema/` — contratti dei dati

Schemi [Zod](https://zod.dev/) dei contenuti: luoghi, punti di interesse, bookmark della camera, riferimenti ai monumenti, manifest del mondo. Sono la **fonte di verità** dei contratti ([ADR-0004](../../../docs/adr/0004-contenuti-data-driven-validati-da-schema.md)):

- da qui si deducono i tipi TypeScript;
- Astro li usa per validare le content collections in build;
- `npm run schema:export` ne ricava i JSON Schema in `schemas/`, usati dalla pipeline Python.

I dati veri e propri stanno nella cartella [`content/`](../../../content/README.md) alla radice del repository, non qui.

Schemi presenti:

- `world.ts` (M2.2.1): `content/world.json`, cioè origine della scena, area di interesse e zone. Le regole tra più campi stanno in `worldRuleViolations` e sono ripetute nella pipeline con casi di test condivisi (`tests/fixtures/world-rule-cases.json`).

Gli schemi dei luoghi arrivano in M4.1. Zod si importa da `astro/zod` (ADR-0004, sezione Attuazione).
