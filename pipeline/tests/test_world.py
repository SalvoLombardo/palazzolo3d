"""Lettura e coerenza di `content/world.json` (M2.1.1)."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from palazzolo_pipeline.geo import lonlat_to_utm33
from palazzolo_pipeline.world import WorldError, load_world, parse_world

REPO_ROOT = Path(__file__).resolve().parents[2]
WORLD_PATH = REPO_ROOT / "content" / "world.json"
VALID: dict[str, Any] = json.loads(WORLD_PATH.read_text(encoding="utf-8"))


def test_the_origin_is_the_osm_point_rounded_to_the_metre() -> None:
    # L'origine è documentata: il punto OSM registrato, convertito in UTM 33N e arrotondato
    # al metro, deve dare esattamente i valori del file. Chi cambia uno dei due se ne accorge.
    world = load_world(WORLD_PATH)
    easting, northing = lonlat_to_utm33(world.origin_osm.lon, world.origin_osm.lat)
    assert (round(easting), round(northing)) == (world.origin.easting, world.origin.northing)


def test_the_origin_matches_the_shared_test_vectors() -> None:
    vectors = json.loads((REPO_ROOT / "tests" / "fixtures" / "geo-vectors.json").read_text())
    origin = load_world(WORLD_PATH).origin
    assert vectors["origin"] == {
        "easting": origin.easting,
        "northing": origin.northing,
        "elevation": origin.elevation,
    }


def test_missing_file_is_reported(tmp_path: Path) -> None:
    with pytest.raises(WorldError, match="not found"):
        load_world(tmp_path / "world.json")


def test_invalid_json_is_reported(tmp_path: Path) -> None:
    path = tmp_path / "world.json"
    path.write_text("{", encoding="utf-8")
    with pytest.raises(WorldError, match="Invalid JSON"):
        load_world(path)


def _with(path: list[str], value: object) -> dict[str, Any]:
    raw = copy.deepcopy(VALID)
    table = raw
    for key in path[:-1]:
        table = table[key]
    table[path[-1]] = value
    return raw


@pytest.mark.parametrize(
    ("path", "value", "message"),
    [
        (["crs"], "EPSG:4326", "ADR-0003"),
        (["origin"], [], "origin must be an object"),
        (["origin", "easting"], "491489", "origin.easting must be a number"),
        (["origin", "elevation"], True, "origin.elevation must be a number"),
        (["origin", "osm"], None, "origin.osm must be an object"),
        (["origin", "osm", "element"], "", "origin.osm.element must be a non-empty string"),
    ],
)
def test_invalid_fields_are_reported(path: list[str], value: object, message: str) -> None:
    with pytest.raises(WorldError, match=message):
        parse_world(_with(path, value))


def test_non_object_is_rejected() -> None:
    with pytest.raises(WorldError, match="must contain an object"):
        parse_world([])
