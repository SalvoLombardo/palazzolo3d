"""Lettura e coerenza di `content/world.json` (M2.1.1, M2.2.1)."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from palazzolo_pipeline.geo import lonlat_to_utm33
from palazzolo_pipeline.world import REPO_ROOT, WorldError, load_world, parse_world

WORLD_PATH = REPO_ROOT / "content" / "world.json"
VALID: dict[str, Any] = json.loads(WORLD_PATH.read_text(encoding="utf-8"))
# Stessi casi di `src/content/schema/world.test.ts`.
RULE_CASES: dict[str, Any] = json.loads(
    (REPO_ROOT / "tests" / "fixtures" / "world-rule-cases.json").read_text(encoding="utf-8")
)


def test_the_real_world_file_is_valid() -> None:
    world = load_world(WORLD_PATH)
    assert [zone.id for zone in world.zones] == [
        "piazza-del-popolo",
        "corso-vittorio-emanuele",
        "piazza-san-paolo",
    ]
    assert world.zone("piazza-san-paolo").name == "Piazza San Paolo"


def test_unknown_zone_is_reported() -> None:
    with pytest.raises(WorldError, match="Unknown zone 'nowhere'"):
        load_world(WORLD_PATH).zone("nowhere")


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
        (["crs"], "EPSG:4326", "crs: 'EPSG:32633' was expected"),
        (["origin", "easting"], "491489", "origin.easting: '491489' is not of type 'number'"),
        (["origin", "osm", "element"], "way-1", "origin.osm.element: 'way-1' does not match"),
        (["zones"], [], "zones: [] should be non-empty"),
        (["zones", 0, "id"], "Piazza Grande", "zones.0.id: 'Piazza Grande' does not match"),
        (["extra"], True, "Additional properties are not allowed"),
    ],
)
def test_the_exported_schema_rejects_the_wrong_shape(
    path: list[Any], value: object, message: str
) -> None:
    with pytest.raises(WorldError, match=r"does not match schemas/world\.schema\.json") as error:
        parse_world(_with(path, value))
    assert message in str(error.value)


def test_non_object_is_rejected() -> None:
    with pytest.raises(WorldError, match="is not of type 'object'"):
        parse_world([])


@pytest.mark.parametrize("case", RULE_CASES["cases"], ids=lambda case: case["name"])
def test_cross_field_rules_match_the_shared_cases(case: dict[str, Any]) -> None:
    with pytest.raises(WorldError, match="inconsistent") as error:
        parse_world({**VALID, **case["override"]})
    assert case["error"] in str(error.value)


@pytest.mark.parametrize("case", RULE_CASES["valid"], ids=lambda case: case["name"])
def test_cross_field_rules_accept_the_shared_valid_cases(case: dict[str, Any]) -> None:
    parse_world({**VALID, **case["override"]})


def test_inverted_bounds_are_rejected_although_json_schema_cannot_say_it() -> None:
    raw = _with(["aoi", "minEasting"], 9_999_999)
    with pytest.raises(WorldError, match="aoi: min values must be smaller than max values"):
        parse_world(raw)
