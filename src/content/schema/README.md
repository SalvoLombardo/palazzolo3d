# `src/content/schema/` — contratti dei dati

Schemi [Zod](https://zod.dev/) dei contenuti: luoghi, punti di interesse, bookmark della camera, riferimenti ai monumenti, manifest del mondo. Sono la **fonte di verità** dei contratti ([ADR-0004](../../../docs/adr/0004-contenuti-data-driven-validati-da-schema.md)):

- da qui si deducono i tipi TypeScript;
- Astro li usa per validare le content collections in build;
- `npm run schema:export` ne ricava i JSON Schema in `schemas/`, usati dalla pipeline Python.

I dati veri e propri stanno nella cartella [`content/`](../../../content/README.md) alla radice del repository, non qui.

Primi schemi previsti in M4.1.
