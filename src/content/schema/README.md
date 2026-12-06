# `src/content/schema/` — contratti dei dati

Schemi [Zod](https://zod.dev/) dei contenuti: luoghi, punti di interesse, bookmark della camera, riferimenti ai monumenti, manifest del mondo. Sono la **fonte di verità** dei contratti ([ADR-0004](../../../docs/adr/0004-contenuti-data-driven-validati-da-schema.md)):

- da qui si deducono i tipi TypeScript;
- Astro li usa per validare le content collections in build;
- `npm run schema:export` ne ricava i JSON Schema in `schemas/`, usati dalla pipeline Python.

I dati veri e propri stanno nella cartella [`content/`](../../../content/README.md) alla radice del repository, non qui.

Schemi presenti:

- `world.ts` (M2.2.1): `content/world.json`, cioè origine della scena, area di interesse e zone. Le regole tra più campi stanno in `worldRuleViolations` e sono ripetute nella pipeline con casi di test condivisi (`tests/fixtures/world-rule-cases.json`).

- `place.ts` (M4.1, [ADR-0017](../../../docs/adr/0017-modello-dei-contenuti-dei-luoghi.md)): `content/places/<slug>/place.json`, cioè posizione, monumento con segnaposto, inquadrature e punti di interesse. Le regole dello stesso file (identificativi unici, punti di interesse legati al monumento) sono in `superRefine`.
- `placeText.ts` (M4.1): frontmatter dei testi `<lingua>.md` (titolo, sommario, testi dei punti di interesse, immagini con testo alternativo).
- `common.ts`: mattoni condivisi (slug, numeri finiti, punto UTM, elemento OSM).

Le regole tra file diversi (zona esistente, traduzioni complete, immagini presenti, Markdown sicuro) sono in `scripts/lib/content-check.ts` (`npm run content:check`). Zod si importa da `astro/zod` (ADR-0004, sezione Attuazione).
