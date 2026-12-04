# `content/` — i dati del progetto

Solo dati, nessun codice. Tutto è validato dagli schemi in [`src/content/schema/`](../src/content/schema/README.md) (`npm run content:check`, da M4.1).

Struttura prevista:

```text
content/
├── world.json              # origine della scena, zone, impostazioni globali (M2.1)
└── places/<slug>/
    ├── place.json          # posizione, monumento, segnaposto, bookmark, POI
    ├── it.md               # testi in italiano (frontmatter + Markdown, niente HTML grezzo)
    ├── en.md               # testi in inglese
    └── images/             # immagini, ognuna con testo alternativo nel frontmatter
```

Come aggiungere un luogo: [architettura §13](../docs/architecture.md#13-come-si-aggiunge-un-nuovo-luogo).

Licenza dei contenuti originali: CC BY 4.0 (vedi README principale).
