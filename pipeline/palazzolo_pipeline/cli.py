"""Interfaccia a riga di comando della pipeline.

Comandi (docs/data-pipeline.md):
- `fetch`: scarica le fonti (DEM, OSM) e ne verifica i checksum;
- `build`: genera terreno, edifici e strade per tutte le zone o per una sola;
- `validate`: verifica output e manifest contro gli schemi.

Si usa `argparse` della libreria standard: per pochi comandi non serve una dipendenza.
`fetch` è attivo da M2.2.2 (DEM), `prepare` da M2.3.1 (raster di lavoro per zona);
`build` e `validate` verranno riempiti in M2.3 e M3.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from palazzolo_pipeline import __version__
from palazzolo_pipeline.config import ConfigError, SourceConfig, load_config
from palazzolo_pipeline.sources.coverage import uncovered_points
from palazzolo_pipeline.sources.fetch import (
    Downloader,
    FetchError,
    fetch_source,
    http_download,
    read_lock,
    write_lock,
)
from palazzolo_pipeline.terrain.raster import RasterError, sample_dem, write_raster, zone_grid
from palazzolo_pipeline.world import REPO_ROOT, WorldError, Zone, load_world

DEFAULT_CONFIG = Path(__file__).resolve().parent.parent / "config" / "palazzolo.toml"
DEFAULT_WORLD = REPO_ROOT / "content" / "world.json"
DATA_DIR = Path(__file__).resolve().parent.parent / "data"

# Codici di uscita: 0 successo, 1 errore di dati/configurazione, 2 uso errato (argparse),
# 3 comando non ancora implementato.
EXIT_OK = 0
EXIT_CONFIG_ERROR = 1
EXIT_NOT_IMPLEMENTED = 3


def build_parser() -> argparse.ArgumentParser:
    """Costruisce il parser degli argomenti (separato da `main` per poterlo testare)."""
    parser = argparse.ArgumentParser(
        prog="palazzolo-pipeline",
        description="Build the 3D world data of Palazzolo Acreide from DEM and OpenStreetMap.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument(
        "--config",
        type=Path,
        default=DEFAULT_CONFIG,
        help="path to the TOML configuration (default: config/palazzolo.toml)",
    )
    parser.add_argument(
        "--world",
        type=Path,
        default=DEFAULT_WORLD,
        help="path to the world file with origin, area and zones (default: content/world.json)",
    )

    commands = parser.add_subparsers(dest="command", required=True, metavar="COMMAND")
    fetch = commands.add_parser("fetch", help="download sources and verify checksums")
    fetch.add_argument(
        "--update-lock",
        action="store_true",
        help="accept changed sources and rewrite their checksums in data/manifest.lock.json",
    )
    fetch.add_argument(
        "--data-dir",
        type=Path,
        default=DATA_DIR,
        help="where to put raw files and the lock (default: pipeline/data)",
    )
    prepare = commands.add_parser(
        "prepare", help="reproject and clip the DEM into one working raster per zone"
    )
    prepare.add_argument("--zone", help="prepare only this zone (default: all zones)")
    prepare.add_argument(
        "--data-dir",
        type=Path,
        default=DATA_DIR,
        help="where raw files are and working rasters go (default: pipeline/data)",
    )
    build = commands.add_parser("build", help="generate terrain, buildings and roads")
    build.add_argument("--zone", help="build only this zone (default: all zones)")
    commands.add_parser("validate", help="validate outputs and manifest against the schemas")
    return parser


def main(argv: Sequence[str] | None = None, *, download: Downloader = http_download) -> int:
    """Punto di ingresso. Restituisce il codice di uscita invece di chiamare `sys.exit`.

    `download` si può sostituire nei test: nessun test scarica davvero dalla rete.
    """
    args = build_parser().parse_args(argv)

    try:
        config = load_config(args.config)
        world = load_world(args.world)
        if args.command in ("build", "prepare") and args.zone is not None:
            world.zone(args.zone)  # fallisce subito se la zona non esiste
    except (ConfigError, WorldError) as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR

    if args.command == "fetch":
        missing = uncovered_points(world.aoi, config.sources)
        if missing:
            easting, northing = missing[0]
            print(
                f"error: the configured sources do not cover the area of interest "
                f"(e.g. E {easting:.0f}, N {northing:.0f}, EPSG:32633)",
                file=sys.stderr,
            )
            return EXIT_CONFIG_ERROR
        return _fetch(config.sources, args.data_dir, args.update_lock, download)

    if args.command == "prepare":
        zones = world.zones if args.zone is None else (world.zone(args.zone),)
        return _prepare(config.sources, zones, args.data_dir)

    milestone = {"build": "M2.3", "validate": "M2.3"}[args.command]
    print(
        f"'{args.command}' is not implemented yet (planned in {milestone}, see docs/roadmap.md)",
        file=sys.stderr,
    )
    return EXIT_NOT_IMPLEMENTED


def _fetch(
    sources: tuple[SourceConfig, ...], data_dir: Path, update_lock: bool, download: Downloader
) -> int:
    lock_path = data_dir / "manifest.lock.json"
    lock = read_lock(lock_path)
    try:
        for source in sources:
            path, outcome = fetch_source(
                source, data_dir / "raw", lock, download=download, update_lock=update_lock
            )
            print(f"{source.id}: {outcome} ({path.name})")
    except FetchError as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    finally:
        # Anche se una fonte fallisce, le voci già fissate dalle precedenti restano nel lock.
        write_lock(lock_path, lock)
    return EXIT_OK


def _prepare(sources: tuple[SourceConfig, ...], zones: tuple[Zone, ...], data_dir: Path) -> int:
    dem_files = [data_dir / "raw" / source.filename for source in sources if source.kind == "dem"]
    missing = [path.name for path in dem_files if not path.exists()]
    if missing:
        print(f"error: missing {', '.join(missing)}: run `fetch` first", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    try:
        for zone in zones:
            grid = zone_grid(zone.bounds)
            output = data_dir / "work" / "terrain" / f"{zone.id}.tif"
            write_raster(output, sample_dem(dem_files, grid), grid)
            print(f"{zone.id}: {grid.width}x{grid.height} nodes -> {output.name}")
    except RasterError as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
