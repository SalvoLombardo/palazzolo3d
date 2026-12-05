"""Lettura di `content/world.json`: origine della scena, area di interesse, zone (M2.1-M2.2).

Due livelli di controllo, come nel sito:

1. **forma**: il JSON Schema `schemas/world.schema.json`, esportato dallo schema Zod
   `src/content/schema/world.ts` (ADR-0004). Un solo contratto, scritto una volta;
2. **regole tra più campi** (zone dentro l'area, senza sovrapposizioni, identificativi unici):
   JSON Schema non le esprime, quindi sono ripetute qui e in `worldRuleViolations` (TS),
   verificate con gli stessi casi (`tests/fixtures/world-rule-cases.json`).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator

from .geo import SceneOrigin

REPO_ROOT = Path(__file__).resolve().parents[2]
WORLD_SCHEMA_PATH = REPO_ROOT / "schemas" / "world.schema.json"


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
class UtmBounds:
    """Rettangolo allineato agli assi UTM 33N, in metri."""

    min_easting: float
    min_northing: float
    max_easting: float
    max_northing: float

    def contains(self, other: UtmBounds) -> bool:
        return (
            other.min_easting >= self.min_easting
            and other.max_easting <= self.max_easting
            and other.min_northing >= self.min_northing
            and other.max_northing <= self.max_northing
        )

    def contains_point(self, easting: float, northing: float) -> bool:
        return (
            self.min_easting <= easting <= self.max_easting
            and self.min_northing <= northing <= self.max_northing
        )

    def overlaps(self, other: UtmBounds) -> bool:
        """Vero se i due rettangoli condividono un'area; un lato in comune è ammesso."""
        return (
            self.min_easting < other.max_easting
            and other.min_easting < self.max_easting
            and self.min_northing < other.max_northing
            and other.min_northing < self.max_northing
        )


@dataclass(frozen=True, slots=True)
class Zone:
    id: str
    name: str
    bounds: UtmBounds


@dataclass(frozen=True, slots=True)
class World:
    origin: SceneOrigin
    origin_osm: OsmReference
    aoi: UtmBounds
    zones: tuple[Zone, ...]

    def zone(self, zone_id: str) -> Zone:
        for zone in self.zones:
            if zone.id == zone_id:
                return zone
        known = ", ".join(zone.id for zone in self.zones)
        raise WorldError(f"Unknown zone '{zone_id}'. Known zones: {known}")


@cache
def _validator() -> Draft202012Validator:
    schema = json.loads(WORLD_SCHEMA_PATH.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def load_world(path: Path) -> World:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise WorldError(f"World file not found: {path}") from error
    except json.JSONDecodeError as error:
        raise WorldError(f"Invalid JSON in {path}: {error}") from error
    return parse_world(raw)


def _bounds(raw: dict[str, Any]) -> UtmBounds:
    return UtmBounds(
        min_easting=float(raw["minEasting"]),
        min_northing=float(raw["minNorthing"]),
        max_easting=float(raw["maxEasting"]),
        max_northing=float(raw["maxNorthing"]),
    )


def rule_violations(world: World) -> list[str]:
    """Regole tra più campi; stessi messaggi di `worldRuleViolations` in TypeScript."""
    problems: list[str] = []
    # In Zod è un `refine` dello schema dei rettangoli, che il JSON Schema non può portare con
    # sé: qui va controllato a mano.
    named_bounds = [("aoi", world.aoi), *((f"zone {z.id!r}", z.bounds) for z in world.zones)]
    problems.extend(
        f"{name}: min values must be smaller than max values"
        for name, bounds in named_bounds
        if not (
            bounds.min_easting < bounds.max_easting and bounds.min_northing < bounds.max_northing
        )
    )
    if not world.aoi.contains_point(world.origin.easting, world.origin.northing):
        problems.append("origin must lie inside aoi")
    seen: set[str] = set()
    for index, zone in enumerate(world.zones):
        if zone.id in seen:
            problems.append(f'zones[{index}]: duplicate id "{zone.id}"')
        seen.add(zone.id)
        if not world.aoi.contains(zone.bounds):
            problems.append(f'zones[{index}] "{zone.id}" must lie inside aoi')
        problems.extend(
            f'zones "{other.id}" and "{zone.id}" overlap'
            for other in world.zones[:index]
            if other.bounds.overlaps(zone.bounds)
        )
    return problems


def parse_world(raw: object) -> World:
    # Forma: tutti gli errori dello schema insieme, ognuno con il percorso del campo.
    errors = sorted(_validator().iter_errors(raw), key=lambda error: list(error.path))
    if errors:
        details = "; ".join(
            f"{'.'.join(str(part) for part in error.path) or '(root)'}: {error.message}"
            for error in errors
        )
        raise WorldError(f"world.json does not match schemas/world.schema.json: {details}")

    # Da qui la forma è garantita dallo schema: gli accessi diretti non possono fallire.
    assert isinstance(raw, dict)  # noqa: S101 - restringe il tipo per mypy, già verificato
    origin = raw["origin"]
    osm = origin["osm"]
    world = World(
        origin=SceneOrigin(
            easting=float(origin["easting"]),
            northing=float(origin["northing"]),
            elevation=float(origin["elevation"]),
        ),
        origin_osm=OsmReference(
            element=osm["element"], name=osm["name"], lon=float(osm["lon"]), lat=float(osm["lat"])
        ),
        aoi=_bounds(raw["aoi"]),
        zones=tuple(
            Zone(id=zone["id"], name=zone["name"], bounds=_bounds(zone["bounds"]))
            for zone in raw["zones"]
        ),
    )
    problems = rule_violations(world)
    if problems:
        raise WorldError("world.json is inconsistent: " + "; ".join(problems))
    return world
