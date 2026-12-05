# ADR-0004: Contenuti guidati da dati, validati con schema

- **Stato:** Accettato (2026-12-04)
- **Data:** 2026-12-04
- **Collegati:** [architecture.md](../architecture.md#modello-dei-contenuti), [ADR-0001](0001-stack-tecnologico.md)

## Contesto

Luoghi, punti di interesse (POI), testi, traduzioni e riferimenti ai modelli 3D devono:

- poter essere aggiunti **senza modificare il motore**;
- essere validati prima della pubblicazione (un errore in un file di contenuto non deve rompere il sito in produzione);
- essere trattati come **dati non fidati** (in futuro arriveranno da un CMS o da redattori esterni);
- essere letti sia dal sito (TypeScript) sia dalla pipeline (Python, che genera il manifest del mondo).

## Opzioni considerate

1. **JSON Schema scritto a mano** come fonte di verità, tipi TS generati. Pro: neutrale rispetto al linguaggio. Contro: JSON Schema verboso; tipi generati meno ergonomici; Astro usa Zod nativamente.
2. **Zod come fonte di verità**, JSON Schema **esportato** con `z.toJSONSchema()` (nativo in Zod 4) per Python e per gli editor. Pro: un'unica definizione, tipi TS dedotti automaticamente, integrazione nativa con le content collections di Astro, validazione anche a runtime. Contro: la fonte di verità è in TypeScript.
3. **Pydantic come fonte di verità**, JSON Schema esportato per il frontend. Contro: il consumatore principale è il frontend; perderemmo l'integrazione Astro.

## Decisione

**Opzione 2.**

- Schemi in `src/content/schema/` (Zod 4). Esempi: `PlaceSchema`, `PoiSchema`, `MonumentAssetSchema`, `WorldManifestSchema`, `CameraBookmarkSchema`.
- Script `npm run schema:export` scrive i JSON Schema in `schemas/*.schema.json` (committati: un test in CI verifica che siano aggiornati).
- La pipeline Python valida input/output con `jsonschema` su quegli stessi file.
- **Formato dei contenuti**:
  - dati strutturati e indipendenti dalla lingua (posizione, orientamento, camera, riferimento al modello, segnaposto) in **JSON**: `content/places/<slug>/place.json`;
  - testi per lingua in **Markdown con frontmatter**: `content/places/<slug>/it.md`, `en.md`;
  - Markdown limitato: **niente HTML grezzo** (rifiutato in build), link esterni marcati e con `rel="noopener noreferrer"`.
- La CI fallisce se: un file non rispetta lo schema; manca una traduzione obbligatoria; un riferimento (POI → luogo, luogo → zona) non esiste; un'immagine non ha testo alternativo.

### Attuazione (M2.2.1, 2026-12-05)

- Il primo schema è `src/content/schema/world.ts` (`WorldSchema`). Zod si importa da **`astro/zod`**, la copia di Zod 4 che Astro usa per le content collections: nessuna dipendenza in più e la stessa versione ovunque.
- `npm run schema:export` (`scripts/export-schemas.ts`) scrive `schemas/world.schema.json` con `z.toJSONSchema(…, { io: 'input' })`. Un test Vitest fallisce se il file versionato non è aggiornato.
- La pipeline lo usa con **jsonschema** (Draft 2020-12) in `pipeline/palazzolo_pipeline/world.py`.
- **Limite del JSON Schema**: i `refine` di Zod (per esempio min < max di un rettangolo) e le regole tra più campi (zone dentro l'area, zone senza sovrapposizioni, identificativi unici) non vengono esportati. Sono scritti in entrambi i linguaggi (`worldRuleViolations` in TS, `rule_violations` in Python), con gli stessi messaggi e con casi di test condivisi (`tests/fixtures/world-rule-cases.json`).

## Conseguenze

- Il motore riceve solo **oggetti già validati e tipizzati** (`WorldManifest`), mai file grezzi.
- Un CMS headless futuro dovrà soltanto produrre file/JSON conformi agli stessi schemi (o essere letto da un *loader* Astro che valida con gli stessi Zod).
- Costo: chi aggiunge un campo deve aggiornare lo schema (è voluto: il contratto è esplicito).
