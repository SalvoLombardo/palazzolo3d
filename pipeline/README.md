# `pipeline/` — pipeline dei dati geografici

Progetto Python che trasforma DEM e dati OpenStreetMap in file glTF per il sito. Documentazione completa: [docs/data-pipeline.md](../docs/data-pipeline.md).

Stato: **scheletro** (M0.3). Comandi presenti, logica in arrivo con M2 (terreno) e M3 (edifici e strade).

## Requisiti

- [uv](https://docs.astral.sh/uv/): gestisce Python 3.14 (versione in `.python-version`), l'ambiente virtuale e le dipendenze fissate in `uv.lock`.

## Comandi

```bash
cd pipeline
uv sync                                   # crea .venv e installa le dipendenze dal lockfile
uv run palazzolo-pipeline --help
uv run palazzolo-pipeline fetch           # scarica le fonti in data/raw/ e verifica i checksum del lock
uv run palazzolo-pipeline fetch --update-lock  # accetta una fonte cambiata (da fare in una PR)
uv run palazzolo-pipeline prepare [--zone ID]  # raster di lavoro per zona in data/work/terrain/
uv run palazzolo-pipeline extract-osm     # GeoJSON di edifici e strade (ODbL) in output/odbl/
uv run palazzolo-pipeline build [--zone ID]  # GLB del terreno + manifest in public/world/
uv run palazzolo-pipeline validate        # manifest contro lo schema e impronte dei file

uv run pytest                             # test
uv run ruff check . ../blender && uv run ruff format --check . ../blender   # lint e formattazione
uv run mypy palazzolo_pipeline tests ../blender/scripts   # tipi (modalità strict)
uv run pip-audit --skip-editable          # vulnerabilità note nelle dipendenze
```

## Struttura

```text
pipeline/
├── config/palazzolo.toml      # configurazione: CRS (poi fonti e parametri); zone e AOI in content/world.json
├── palazzolo_pipeline/
│   ├── cli.py                 # comandi
│   ├── config.py              # lettura e convalida della configurazione
│   ├── geo.py                 # WGS84 → UTM 33N (pyproj) → scena (ADR-0003)
│   ├── world.py               # lettura di content/world.json: JSON Schema + regole tra campi
│   ├── terrain/
│   │   ├── raster.py          # DEM → griglia UTM 33N per zona (bilineare puntuale)
│   │   ├── mesh.py            # griglia → TIN adattiva con gonne (ADR-0010)
│   │   └── build.py           # raster → mesh → GLB della zona
│   ├── gltf.py                # scrittura GLB deterministica (ADR-0011)
│   ├── manifest.py            # manifest del mondo: schema, regole, file
│   ├── osm_export.py          # snapshot OSM → GeoJSON sotto ODbL (M3.1.2)
│   └── sources/
│       ├── fetch.py           # download con sha256 fissati in data/manifest.lock.json, nuovi tentativi
│       ├── overpass.py        # query Overpass a data fissa, snapshot normalizzato (M3.1.1)
│       └── coverage.py        # le fonti coprono l'area di interesse?
├── output/odbl/               # GeoJSON derivati da OSM, versionati, licenza ODbL (LICENSE)
└── tests/
```
