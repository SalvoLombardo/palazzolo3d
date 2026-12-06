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

## Scrivere un luogo

Modello completo e motivazioni: [ADR-0017](../docs/adr/0017-modello-dei-contenuti-dei-luoghi.md); un esempio valido è in `tests/fixtures/content-check/content/places/`.

- **`place.json`** non contiene testi. Coordinate:
  - posizione del luogo, ancoraggio del monumento e punti di vista sono in **metri UTM 33N** (`easting`, `northing`), come `world.json`. Da OSM si convertono con la pipeline (`palazzolo_pipeline.geo`); il campo `osm` (`"way/123"`) registra da dove vengono;
  - le **inquadrature** (`bookmarks`) sono in coordinate di scena `[x, y, z]`: aprire `/it/esplora/?debug`, portare la camera dove serve e copiare posizione e bersaglio dal pannello. La prima inquadratura è quella d'arrivo;
  - un punto di interesse sul monumento usa `"frame": "monument"` e un `offset` `[destra, su, avanti]` in metri, guardando la facciata da fuori;
  - `headingDeg` è la direzione verso cui guarda la facciata, in gradi da nord in senso orario.
- **`it.md`, `en.md`**: frontmatter YAML tra due righe `---` con `title`, `summary`, `pois` (nome e descrizione di ogni punto di interesse di `place.json`) e `images` (`file`, `alt` obbligatorio, `credit` se l'immagine non è nostra). Il corpo è Markdown **senza HTML**: per un `<` letterale si scrive `\<`. I link sono ammessi solo verso `https:`, `http:`, `mailto:` o percorsi relativi.
- **`npm run content:check`** segnala ogni problema come `file:riga: messaggio`.

Come aggiungere un luogo: [architettura §13](../docs/architecture.md#13-come-si-aggiunge-un-nuovo-luogo).

Licenza dei contenuti originali: CC BY 4.0 (vedi README principale).
