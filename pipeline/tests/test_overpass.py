"""Test dello snapshot OSM (M3.1.1): query, normalizzazione, lettura.

La fixture `fixtures/osm/overpass-response.json` è **inventata** (coordinate e id fittizi,
vicino a Palazzolo): ha la forma di una risposta Overpass vera, metadati variabili compresi,
ma non contiene dati OSM, quindi nessun problema di licenza.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from palazzolo_pipeline.geo import UTM_33N, WGS84, transform_point
from palazzolo_pipeline.sources.fetch import FetchError, fetch_file
from palazzolo_pipeline.sources.overpass import (
    BBox,
    OsmError,
    aoi_bbox,
    build_query,
    normalize_snapshot,
    parse_osm,
    query_url,
)
from palazzolo_pipeline.world import REPO_ROOT, UtmBounds, load_world

FIXTURE = Path(__file__).parent / "fixtures" / "osm" / "overpass-response.json"
DATE = "2026-12-01T00:00:00Z"


def _response() -> dict[str, Any]:
    raw: dict[str, Any] = json.loads(FIXTURE.read_text(encoding="utf-8"))
    return raw


def _bytes(document: dict[str, Any]) -> bytes:
    return json.dumps(document).encode()


# --- Query -------------------------------------------------------------------------------


def test_the_bbox_contains_every_corner_of_the_area_of_interest() -> None:
    aoi = load_world(REPO_ROOT / "content" / "world.json").aoi
    bbox = aoi_bbox(aoi, UTM_33N)
    for easting in (aoi.min_easting, aoi.max_easting):
        for northing in (aoi.min_northing, aoi.max_northing):
            lon, lat = transform_point(UTM_33N, WGS84, easting, northing)
            assert bbox.west <= lon <= bbox.east
            assert bbox.south <= lat <= bbox.north
    # Arrotondato verso l'esterno a 1e-5 gradi: nessuna cifra oltre la quinta.
    for value in (bbox.south, bbox.west, bbox.north, bbox.east):
        assert round(value, 5) == value


def test_the_bbox_of_a_small_area_stays_small() -> None:
    aoi = UtmBounds(491000, 4101000, 491100, 4101100)
    bbox = aoi_bbox(aoi, UTM_33N)
    # 100 m sono circa 0,0009° di latitudine e 0,0011° di longitudine a 37° N.
    assert 0.0009 <= bbox.north - bbox.south <= 0.0011
    assert 0.0011 <= bbox.east - bbox.west <= 0.0014


def test_the_query_asks_buildings_and_roads_at_the_fixed_date() -> None:
    query = build_query(BBox(37.05, 14.89, 37.07, 14.91), DATE)
    assert f'[date:"{DATE}"]' in query
    # Ordine di Overpass: sud, ovest, nord, est.
    assert 'way["building"](37.05000,14.89000,37.07000,14.91000);' in query
    assert 'relation["building"]["type"="multipolygon"]' in query
    assert 'way["highway"]' in query
    # I nodi delle vie arrivano insieme alle vie; niente metadati di modifica (autori).
    assert "(._;>;);" in query
    assert "out body;" in query
    assert "meta" not in query


@pytest.mark.parametrize("bad", ["2026-12-01", "2026-12-01T00:00:00", "ieri", ""])
def test_the_query_refuses_dates_that_are_not_full_utc_instants(bad: str) -> None:
    with pytest.raises(OsmError, match="OSM date"):
        build_query(BBox(37.05, 14.89, 37.07, 14.91), bad)


def test_the_url_encodes_the_whole_query() -> None:
    url = query_url("https://overpass.example/api/interpreter", 'a["b"];\n')
    assert url == "https://overpass.example/api/interpreter?data=a%5B%22b%22%5D%3B%0A"
    with pytest.raises(OsmError, match="https"):
        query_url("http://overpass.example/api/interpreter", "x")


# --- Normalizzazione ---------------------------------------------------------------------


def test_normalization_drops_the_variable_metadata_and_sorts_the_elements() -> None:
    normalized = json.loads(normalize_snapshot(FIXTURE.read_bytes()))
    assert set(normalized) == {"elements"}
    keys = [(e["type"], e["id"]) for e in normalized["elements"]]
    assert keys[0] == ("node", 101)
    assert keys[-1] == ("relation", 5001)
    order = {"node": 0, "way": 1, "relation": 2}
    assert keys == sorted(keys, key=lambda key: (order[key[0]], key[1]))


def test_two_responses_with_the_same_data_give_the_same_bytes() -> None:
    first = _response()
    second = _response()
    second["osm3s"]["timestamp_osm_base"] = "2026-12-07T10:11:12Z"
    second["generator"] = "Overpass API 0.7.63"
    second["elements"].reverse()
    assert normalize_snapshot(_bytes(first)) == normalize_snapshot(_bytes(second))
    # Ed è idempotente: normalizzare uno snapshot normalizzato non cambia nulla.
    once = normalize_snapshot(_bytes(first))
    assert normalize_snapshot(once) == once


def test_a_change_in_the_data_changes_the_bytes() -> None:
    changed = _response()
    for element in changed["elements"]:
        if element["id"] == 1002 and element["type"] == "way":
            element["tags"]["height"] = "19"
    assert normalize_snapshot(_bytes(changed)) != normalize_snapshot(_bytes(_response()))


@pytest.mark.parametrize(
    ("raw", "message"),
    [
        (b"<html>Too many requests</html>", "not JSON"),
        (b'{"version": 0.6}', "no 'elements'"),
        (b'{"elements": [], "remark": "runtime error: Query timed out"}', "timed out"),
        (b'{"elements": [{"type": "area", "id": 1}]}', "valid type and id"),
        (b'{"elements": [{"type": "node", "id": "1"}]}', "valid type and id"),
        (b'{"elements": [42]}', "not an object"),
    ],
)
def test_normalization_refuses_broken_responses(raw: bytes, message: str) -> None:
    with pytest.raises(OsmError, match=message):
        normalize_snapshot(raw)


# --- Lettura -----------------------------------------------------------------------------


def test_the_fixture_is_parsed_into_nodes_ways_and_relations() -> None:
    data = parse_osm(FIXTURE.read_bytes())

    assert len(data.nodes) == 19
    assert data.nodes[101] == (14.9, 37.06)
    assert [way_id for way_id, _ in data.ways_with("building")] == [1001, 1002]
    assert [way_id for way_id, _ in data.ways_with("highway")] == [1005]
    church = data.ways[1002]
    assert church.tags["height"] == "18"
    assert church.nodes[0] == church.nodes[-1]  # via chiusa: un anello

    [(relation_id, courtyard)] = data.relations_with("building")
    assert relation_id == 5001
    assert [(m.type, m.ref, m.role) for m in courtyard.members] == [
        ("way", 1003, "outer"),
        ("way", 1004, "inner"),
    ]
    # Le vie del multipoligono non hanno tag propri: l'edificio è la relazione.
    assert data.ways[1003].tags == {}


def _with(element: dict[str, Any]) -> bytes:
    document = _response()
    document["elements"].append(element)
    return _bytes(document)


@pytest.mark.parametrize(
    ("element", "message"),
    [
        ({"type": "way", "id": 9, "nodes": [101, 999]}, r"missing node\(s\): \[999\]"),
        ({"type": "way", "id": 9, "nodes": [101]}, "at least two node ids"),
        ({"type": "way", "id": 9, "nodes": [101, True]}, "at least two node ids"),
        ({"type": "node", "id": 9, "lon": 200.0, "lat": 37.0}, "invalid coordinates"),
        ({"type": "node", "id": 9, "lon": 14.9}, "invalid coordinates"),
        ({"type": "node", "id": 101, "lon": 14.9, "lat": 37.0}, "appears twice"),
        ({"type": "way", "id": 9, "nodes": [101, 102], "tags": {"a": 1}}, "invalid tags"),
        ({"type": "relation", "id": 9, "members": []}, "must have members"),
        ({"type": "relation", "id": 9, "members": [{"type": "way", "ref": 1}]}, "invalid member"),
    ],
)
def test_inconsistent_snapshots_are_refused(element: dict[str, Any], message: str) -> None:
    with pytest.raises(OsmError, match=message):
        parse_osm(_with(element))


# --- Download con lock -------------------------------------------------------------------


def _serve(document: dict[str, Any]) -> Any:
    def download(url: str) -> Iterator[bytes]:
        raw = _bytes(document)
        # A blocchi, come una risposta vera: la normalizzazione li riunisce.
        yield raw[:100]
        yield raw[100:]

    return download


def test_the_snapshot_is_locked_on_its_normalized_content(tmp_path: Path) -> None:
    lock: dict[str, Any] = {}
    target = tmp_path / "osm.json"
    url = query_url("https://overpass.example/api/interpreter", "query")

    _, outcome = fetch_file(
        "osm-test",
        url,
        target,
        lock,
        download=_serve(_response()),
        normalize=normalize_snapshot,
        today=date(2026, 12, 6),
    )
    assert outcome == "locked"
    assert target.read_bytes() == normalize_snapshot(FIXTURE.read_bytes())

    # Una nuova risposta con metadati diversi ma stessi dati: stesso checksum.
    target.unlink()
    later = _response()
    later["osm3s"]["timestamp_osm_base"] = "2027-01-01T00:00:00Z"
    _, outcome = fetch_file(
        "osm-test", url, target, lock, download=_serve(later), normalize=normalize_snapshot
    )
    assert outcome == "downloaded"


def test_a_snapshot_with_different_data_stops_the_pipeline(tmp_path: Path) -> None:
    lock: dict[str, Any] = {}
    target = tmp_path / "osm.json"
    url = query_url("https://overpass.example/api/interpreter", "query")
    fetch_file(
        "osm-test", url, target, lock, download=_serve(_response()), normalize=normalize_snapshot
    )
    target.unlink()

    changed = _response()
    changed["elements"].pop()
    with pytest.raises(FetchError, match="checksum mismatch"):
        fetch_file(
            "osm-test", url, target, lock, download=_serve(changed), normalize=normalize_snapshot
        )
    assert not target.exists()


def test_an_error_page_from_overpass_leaves_no_file(tmp_path: Path) -> None:
    def busy(url: str) -> Iterator[bytes]:
        yield b"<html>429 Too Many Requests</html>"

    target = tmp_path / "osm.json"
    with pytest.raises(FetchError, match="invalid response"):
        fetch_file(
            "osm-test",
            "https://x.example/?data=q",
            target,
            {},
            download=busy,
            normalize=normalize_snapshot,
        )
    assert not target.exists()
    assert not target.with_name("osm.json.part").exists()
