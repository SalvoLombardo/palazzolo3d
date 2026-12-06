"""Test dei GeoJSON derivati da OSM sotto ODbL (M3.1.2).

Si usano la fixture inventata di `test_overpass.py` e, per gli scarti, piccoli snapshot
costruiti nel test. L'ultimo gruppo controlla i file versionati in `pipeline/output/odbl/`.
"""

from __future__ import annotations

import json
from itertools import pairwise
from pathlib import Path
from typing import Any

import pytest
from shapely.geometry import shape

from palazzolo_pipeline.cli import ODBL_DIR, main
from palazzolo_pipeline.osm_export import (
    COORDINATE_DECIMALS,
    building_features,
    export_odbl,
    feature_collection,
    road_features,
)
from palazzolo_pipeline.sources.overpass import parse_osm

FIXTURE = Path(__file__).parent / "fixtures" / "osm" / "overpass-response.json"
DATE = "2026-12-01T00:00:00Z"
ATTRIBUTION = "© OpenStreetMap contributors"


def _signed_area(ring: list[list[float]]) -> float:
    return 0.5 * sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in pairwise(ring))


def _snapshot(nodes: dict[int, tuple[float, float]], *elements: dict[str, Any]) -> bytes:
    """Uno snapshot minimo: i nodi dati più le vie e relazioni passate."""
    node_elements = [
        {"type": "node", "id": i, "lon": lon, "lat": lat} for i, (lon, lat) in nodes.items()
    ]
    return json.dumps({"elements": node_elements + list(elements)}).encode()


#: Un quadrato di nodi da 1 a 4 (senso orario visto da sopra) e uno interno, da 5 a 8.
SQUARE = {1: (14.90, 37.06), 2: (14.90, 37.07), 3: (14.91, 37.07), 4: (14.91, 37.06)}
INNER = {5: (14.903, 37.063), 6: (14.903, 37.066), 7: (14.906, 37.066), 8: (14.906, 37.063)}


def _way(way_id: int, nodes: list[int], **tags: str) -> dict[str, Any]:
    return {"type": "way", "id": way_id, "nodes": nodes, "tags": tags}


def _relation(*members: tuple[int, str]) -> dict[str, Any]:
    return {
        "type": "relation",
        "id": 77,
        "members": [{"type": "way", "ref": ref, "role": role} for ref, role in members],
        "tags": {"building": "yes", "type": "multipolygon"},
    }


def test_every_building_and_road_of_the_fixture_becomes_a_feature_with_its_osm_id() -> None:
    data = parse_osm(FIXTURE.read_bytes())
    buildings, skipped, repaired = building_features(data)
    roads = road_features(data)

    assert skipped == []
    assert repaired == []
    assert [f["properties"]["osm_id"] for f in buildings] == [
        "way/1001",
        "way/1002",
        "relation/5001",
    ]
    assert [f["properties"]["osm_id"] for f in roads] == ["way/1005"]
    for feature in buildings + roads:
        assert feature["id"] == feature["properties"]["osm_id"]
    # I tag passano intatti: serviranno per altezze e materiali (M3.2).
    assert buildings[1]["properties"]["tags"]["height"] == "18"
    assert roads[0]["geometry"]["type"] == "LineString"
    assert len(roads[0]["geometry"]["coordinates"]) == 3


def test_buildings_carry_their_height_and_its_source() -> None:
    buildings, _, _ = building_features(parse_osm(FIXTURE.read_bytes()))
    heights = [(f["properties"]["height_m"], f["properties"]["height_source"]) for f in buildings]
    # Casa con 2 piani, chiesa con `height`, palazzo con 3 piani.
    assert heights == [(6.6, "building:levels"), (18.0, "height"), (9.9, "building:levels")]


def test_an_invalid_footprint_is_repaired_and_reported() -> None:
    # Papillon: i nodi 1, 3, 2, 4 fanno incrociare i lati.
    snapshot = _snapshot(SQUARE, _way(10, [1, 3, 2, 4, 1], building="yes"))
    buildings, skipped, repaired = building_features(parse_osm(snapshot))

    assert skipped == []
    assert repaired == ["way/10"]
    assert buildings[0]["geometry"]["type"] == "MultiPolygon"
    assert shape(buildings[0]["geometry"]).is_valid


def test_rings_follow_the_right_hand_rule_and_the_courtyard_stays_inside() -> None:
    data = parse_osm(FIXTURE.read_bytes())
    buildings, _, _ = building_features(data)

    house = buildings[0]["geometry"]
    assert house["type"] == "Polygon"
    [ring] = house["coordinates"]
    assert ring[0] == ring[-1]
    assert _signed_area(ring) > 0  # bordo esterno in senso antiorario

    # Il multipoligono con un solo bordo esterno diventa un poligono con un buco.
    palace = buildings[2]["geometry"]
    assert palace["type"] == "Polygon"
    [outer, courtyard] = palace["coordinates"]
    assert _signed_area(outer) > 0
    assert _signed_area(courtyard) < 0  # cortile in senso orario
    assert abs(_signed_area(courtyard)) < abs(_signed_area(outer))


def test_a_ring_split_into_several_ways_is_joined_even_when_a_way_runs_backwards() -> None:
    # Il quadrato in due metà: 1→2→3 e, al contrario, 1→4→3.
    snapshot = _snapshot(
        SQUARE,
        _way(10, [1, 2, 3]),
        _way(11, [1, 4, 3]),
        _relation((10, "outer"), (11, "outer")),
    )
    buildings, skipped, _ = building_features(parse_osm(snapshot))

    assert skipped == []
    [outer] = buildings[0]["geometry"]["coordinates"]
    assert len(outer) == 5
    assert outer[0] == outer[-1]
    assert _signed_area(outer) > 0


@pytest.mark.parametrize(
    ("elements", "reason"),
    [
        ([_way(10, [1, 2, 3], building="yes")], "not a closed ring"),
        ([_way(10, [1, 2, 3]), _relation((10, "outer"))], "does not close"),
        ([_relation((99, "outer"))], "missing from the snapshot"),
        ([_way(10, [1, 2, 3, 4, 1]), _relation((10, "inner"))], "without outer rings"),
        ([_way(10, [1, 2, 1]), _relation((10, "outer"))], "fewer than 3 corners"),
    ],
)
def test_broken_buildings_are_skipped_with_the_reason(
    elements: list[dict[str, Any]], reason: str
) -> None:
    buildings, skipped, _ = building_features(parse_osm(_snapshot(SQUARE, *elements)))
    assert buildings == []
    [message] = skipped
    assert reason in message


def test_a_courtyard_outside_every_outer_ring_is_skipped() -> None:
    far = {9: (15.0, 38.0), 10: (15.0, 38.01), 11: (15.01, 38.01), 12: (15.01, 38.0)}
    snapshot = _snapshot(
        SQUARE | far,
        _way(10, [1, 2, 3, 4, 1]),
        _way(11, [9, 10, 11, 12, 9]),
        _relation((10, "outer"), (11, "inner")),
    )
    _, skipped, _ = building_features(parse_osm(snapshot))
    assert "inner ring outside every outer ring" in skipped[0]


def test_coordinates_are_rounded_to_about_one_centimetre() -> None:
    snapshot = _snapshot(
        {1: (14.123456789, 37.0), 2: (14.2, 37.987654321)}, _way(10, [1, 2], highway="path")
    )
    [road] = road_features(parse_osm(snapshot))
    assert road["geometry"]["coordinates"] == [[14.1234568, 37.0], [14.2, 37.9876543]]
    assert COORDINATE_DECIMALS == 7


def test_the_collection_is_valid_json_with_one_feature_per_line() -> None:
    data = parse_osm(FIXTURE.read_bytes())
    buildings, _, _ = building_features(data)
    content = feature_collection(buildings, date=DATE, attribution=ATTRIBUTION).decode()

    document = json.loads(content)
    assert document["type"] == "FeatureCollection"
    assert document["license"] == "ODbL-1.0"
    assert document["osm_date"] == DATE
    assert len(document["features"]) == 3
    # Intestazione, tre feature, chiusura.
    assert len(content.splitlines()) == 5
    assert json.loads(feature_collection([], date=DATE, attribution=ATTRIBUTION))["features"] == []


def test_two_exports_give_the_same_bytes_and_a_license_notice(tmp_path: Path) -> None:
    data = parse_osm(FIXTURE.read_bytes())
    report = export_odbl(data, tmp_path / "a", date=DATE, attribution=ATTRIBUTION)
    export_odbl(data, tmp_path / "b", date=DATE, attribution=ATTRIBUTION)

    assert (report.buildings, report.roads, report.skipped, report.repaired) == (3, 1, (), ())
    for name in ("buildings.geojson", "roads.geojson", "LICENSE"):
        assert (tmp_path / "a" / name).read_bytes() == (tmp_path / "b" / name).read_bytes()
    notice = (tmp_path / "a" / "LICENSE").read_text(encoding="utf-8")
    assert "Open Database License (ODbL) 1.0" in notice
    assert "© OpenStreetMap contributors" in notice
    assert DATE in notice


def test_the_command_needs_the_snapshot(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    args = ["extract-osm", "--data-dir", str(tmp_path), "--output-dir", str(tmp_path / "out")]
    assert main(args) == 1
    assert "run `fetch` first" in capsys.readouterr().err

    (tmp_path / "raw").mkdir()
    (tmp_path / "raw" / "osm-palazzolo.json").write_bytes(b'{"elements": [42]}')
    assert main(args) == 1
    assert "not an object" in capsys.readouterr().err

    (tmp_path / "raw" / "osm-palazzolo.json").write_bytes(FIXTURE.read_bytes())
    assert main(args) == 0
    assert "3 buildings (0 repaired), 1 roads" in capsys.readouterr().out
    assert (tmp_path / "out" / "buildings.geojson").exists()


def test_the_command_warns_about_skipped_buildings(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    (tmp_path / "raw").mkdir()
    snapshot = _snapshot(SQUARE, _way(10, [1, 2, 3], building="yes"))
    (tmp_path / "raw" / "osm-palazzolo.json").write_bytes(snapshot)
    args = ["extract-osm", "--data-dir", str(tmp_path), "--output-dir", str(tmp_path / "out")]

    assert main(args) == 0
    captured = capsys.readouterr()
    assert "warning: skipped way/10" in captured.err
    assert "(1 skipped)" in captured.out


def test_the_command_needs_an_osm_section(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    config = tmp_path / "palazzolo.toml"
    config.write_text('crs = "EPSG:32633"\n', encoding="utf-8")
    assert main(["--config", str(config), "extract-osm", "--data-dir", str(tmp_path)]) == 1
    assert "no [osm] section" in capsys.readouterr().err


# --- File versionati ---------------------------------------------------------------------


@pytest.mark.parametrize("name", ["buildings.geojson", "roads.geojson"])
def test_every_versioned_feature_has_an_osm_id(name: str) -> None:
    document = json.loads((ODBL_DIR / name).read_text(encoding="utf-8"))
    assert document["license"] == "ODbL-1.0"
    assert document["features"], f"{name} is empty"
    ids = [feature["properties"]["osm_id"] for feature in document["features"]]
    assert all(isinstance(i, str) and i.split("/")[0] in {"way", "relation"} for i in ids)
    assert len(ids) == len(set(ids))


def test_every_versioned_building_is_valid_and_has_a_height_with_its_source() -> None:
    document = json.loads((ODBL_DIR / "buildings.geojson").read_text(encoding="utf-8"))
    for feature in document["features"]:
        osm_id = feature["properties"]["osm_id"]
        assert shape(feature["geometry"]).is_valid, osm_id
        assert feature["geometry"]["type"] in {"Polygon", "MultiPolygon"}, osm_id
        assert feature["properties"]["height_m"] > 0, osm_id
        assert feature["properties"]["height_source"], osm_id


def test_the_versioned_files_carry_the_license_notice() -> None:
    notice = (ODBL_DIR / "LICENSE").read_text(encoding="utf-8")
    assert "ODbL" in notice
    assert "© OpenStreetMap contributors" in notice
