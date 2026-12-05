"""Lettura di `content/world.json`: origine della scena (M2.1).

Convalida a mano, campo per campo, finché il file è piccolo. Con le zone (M2.2.1) arriverà
lo schema Zod esportato in JSON Schema, contratto unico tra sito e pipeline (ADR-0004).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from .geo import UTM_33N, SceneOrigin


class WorldError(ValueError):
    """`world.json` non è valido. Il messaggio indica cosa correggere."""


@dataclass(frozen=True, slots=True)
class OsmReference:
    """Elemento OSM da cui è stata ricavata l'origine, con il punto usato (WGS84, gradi)."""

    element: str
    name: str
    lon: float
    lat: float


@dataclass(frozen=True, slots=True)
class World:
    origin: SceneOrigin
    origin_osm: OsmReference


def load_world(path: Path) -> World:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise WorldError(f"World file not found: {path}") from error
    except json.JSONDecodeError as error:
        raise WorldError(f"Invalid JSON in {path}: {error}") from error
    return parse_world(raw)


def _number(table: dict[str, object], key: str, where: str) -> float:
    value = table.get(key)
    # `bool` è una sottoclasse di `int` in Python: va escluso esplicitamente.
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise WorldError(f"{where}.{key} must be a number, got {value!r}")
    return float(value)


def _string(table: dict[str, object], key: str, where: str) -> str:
    value = table.get(key)
    if not isinstance(value, str) or not value:
        raise WorldError(f"{where}.{key} must be a non-empty string, got {value!r}")
    return value


def _table(table: dict[str, object], key: str, where: str) -> dict[str, object]:
    value = table.get(key)
    if not isinstance(value, dict):
        raise WorldError(f"{where}.{key} must be an object")
    return value


def parse_world(raw: object) -> World:
    if not isinstance(raw, dict):
        raise WorldError("world.json must contain an object")
    if raw.get("crs") != UTM_33N:
        raise WorldError(f"'crs' must be '{UTM_33N}' (ADR-0003), got {raw.get('crs')!r}")

    origin = _table(raw, "origin", "world")
    osm = _table(origin, "osm", "origin")
    return World(
        origin=SceneOrigin(
            easting=_number(origin, "easting", "origin"),
            northing=_number(origin, "northing", "origin"),
            elevation=_number(origin, "elevation", "origin"),
        ),
        origin_osm=OsmReference(
            element=_string(osm, "element", "origin.osm"),
            name=_string(osm, "name", "origin.osm"),
            lon=_number(osm, "lon", "origin.osm"),
            lat=_number(osm, "lat", "origin.osm"),
        ),
    )
