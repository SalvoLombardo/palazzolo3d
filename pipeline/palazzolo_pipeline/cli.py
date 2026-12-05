"""Interfaccia a riga di comando della pipeline.

Comandi (docs/data-pipeline.md):
- `fetch`: scarica le fonti (DEM, OSM) e ne verifica i checksum;
- `build`: genera terreno, edifici e strade per tutte le zone o per una sola;
- `validate`: verifica output e manifest contro gli schemi.

Si usa `argparse` della libreria standard: per pochi comandi non serve una dipendenza.
In questa fase (M0.3) i comandi esistono ma non contengono ancora logica: verranno
riempiti in M2 (terreno) e M3 (edifici e strade).
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from palazzolo_pipeline import __version__
from palazzolo_pipeline.config import ConfigError, load_config
from palazzolo_pipeline.world import REPO_ROOT, WorldError, load_world

DEFAULT_CONFIG = Path(__file__).resolve().parent.parent / "config" / "palazzolo.toml"
DEFAULT_WORLD = REPO_ROOT / "content" / "world.json"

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
    commands.add_parser("fetch", help="download sources and verify checksums")
    build = commands.add_parser("build", help="generate terrain, buildings and roads")
    build.add_argument("--zone", help="build only this zone (default: all zones)")
    commands.add_parser("validate", help="validate outputs and manifest against the schemas")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Punto di ingresso. Restituisce il codice di uscita invece di chiamare `sys.exit`."""
    args = build_parser().parse_args(argv)

    try:
        load_config(args.config)
        world = load_world(args.world)
        if args.command == "build" and args.zone is not None:
            world.zone(args.zone)  # fallisce subito se la zona non esiste
    except (ConfigError, WorldError) as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR

    milestone = {"fetch": "M2.2", "build": "M2.3", "validate": "M2.3"}[args.command]
    print(
        f"'{args.command}' is not implemented yet (planned in {milestone}, see docs/roadmap.md)",
        file=sys.stderr,
    )
    return EXIT_NOT_IMPLEMENTED


if __name__ == "__main__":
    sys.exit(main())
