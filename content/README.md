# `content/` — i dati del progetto

Solo dati, nessun codice. Tutto è validato dagli schemi in [`src/content/schema/`](../src/content/schema/README.md) (`npm run content:check`, da M4.1).

Struttura prevista:

```text
content/
├── world.json              # origine della scena (M2.1), area di interesse e zone (M2.2.1)
└── places/<slug>/
    ├── place.json          # posizione, monumento, segnaposto, bookmark, POI
    ├── it.md               # testi in italiano (frontmatter + Markdown, niente HTML grezzo)
    ├── en.md               # testi in inglese
    └── images/             # immagini, ognuna con testo alternativo nel frontmatter
```

`world.json` contiene l'origine della scena (M2.1, ADR-0003), l'area di interesse (`aoi`) e le zone (M2.2.1), tutte in metri UTM 33N. È validato dallo schema `src/content/schema/world.ts` (test Vitest) e, tramite `schemas/world.schema.json`, dalla pipeline. Le zone sono rettangoli che non si sovrappongono (possono condividere un lato) e stanno dentro l'area di interesse.

Come aggiungere un luogo: [architettura §13](../docs/architecture.md#13-come-si-aggiunge-un-nuovo-luogo).

Licenza dei contenuti originali: CC BY 4.0 (vedi README principale).
