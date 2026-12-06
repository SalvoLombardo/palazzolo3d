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
  - `headingDeg` è la direzione verso cui guarda la facciata, in gradi da nord in senso orario;
  - `monument.osm` è l'edificio OSM che il monumento sostituisce: la pipeline lo toglie dagli edifici estrusi (M4.3), quindi dopo averlo cambiato va rigenerato il mondo (`uv run palazzolo-pipeline build`);
  - le misure del segnaposto (`placeholder`) sono quelle esterne; un campanile `centre` deve superare l'altezza della facciata. Il segnaposto si vede in `/it/esplora/` appena il luogo è salvato e il sito ricostruito.
- **`it.md`, `en.md`**: frontmatter YAML tra due righe `---` con `title`, `summary`, `pois` (nome e descrizione di ogni punto di interesse di `place.json`) e `images` (`file`, `alt` obbligatorio, `credit` se l'immagine non è nostra). Il corpo è Markdown **senza HTML**: per un `<` letterale si scrive `\<`. I link sono ammessi solo verso `https:`, `http:`, `mailto:` o percorsi relativi.
- **`npm run content:check`** segnala ogni problema come `file:riga: messaggio`.

## Provenienza dei dati dei tre luoghi (M4.2)

Posizioni ed edifici dallo snapshot OSM del 2026-12-01 (ODbL), quote dal DEM TINITALY. Le misure che le fonti non danno sono **stime**, da verificare con lo studio o sul posto.

| Luogo | Valore | Fonte |
|---|---|---|
| San Sebastiano | posizione, ancoraggio (centro del lato corto nord), larghezza 22 m e profondità 50 m | impronta OSM `way/1060285144`, rettangolo minimo |
| | azimut 9,4° (facciata verso nord) | lato corto che guarda Piazza del Popolo: 55 m liberi davanti, nessun edificio |
| | 3 ordini, campanile al centro della facciata, nessuna cupola, sommità a 42 m | voce di Wikipedia (it), sezione sulla facciata |
| | altezza della facciata 26 m | **stima** (i primi due ordini sotto la cella campanaria) |
| San Paolo | posizione, ancoraggio (centro del corpo che sporge verso la piazza) | impronta OSM `way/302410132` |
| | azimut 155,6° (facciata verso sud-sud-est) | **dedotto**: lato con il corpo sporgente (facciata a torre con portico) e con lo spazio libero più ampio (49 m), rivolto verso la Chiesa Madre (San Nicolò, 79 m a 165°), che le fonti danno sulla stessa piazza. Da verificare |
| | 3 ordini, cella campanaria al centro, cuspide a bulbo, portico a tre archi | voci di Wikipedia (it, en) |
| | larghezza 20 m, profondità 31 m, facciata 22 m, campanile 34 m | **stime**: l'impronta OSM (53 × 21 m) comprende probabilmente edifici annessi |
| Corso Vittorio Emanuele | posizione (punto medio del tratto nella zona) | `way/837942637` |
| Tutti | quote delle inquadrature | DEM TINITALY nei punti di facciata e piazza |

I testi (`it.md`, `en.md`) riportano solo fatti delle fonti citate, scritti con parole nostre: date, autori, numero di ordini e di gradini. Sono bozze brevi: i testi completi e la loro approvazione arrivano con M6.4.

Come aggiungere un luogo: [architettura §13](../docs/architecture.md#13-come-si-aggiunge-un-nuovo-luogo).

Licenza dei contenuti originali: CC BY 4.0 (vedi README principale).
