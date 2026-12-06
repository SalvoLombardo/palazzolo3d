"""Test della lettura e convalida della configurazione."""

from __future__ import annotations

from pathlib import Path

import pytest

from palazzolo_pipeline.cli import DEFAULT_CONFIG
from palazzolo_pipeline.config import WORKING_CRS, ConfigError, load_config, parse_config


def test_the_repository_configuration_is_valid() -> None:
    config = load_config(DEFAULT_CONFIG)
    assert config.crs == WORKING_CRS
    (tinitaly,) = config.sources
    assert tinitaly.id == "tinitaly-w41010"
    assert tinitaly.filename == "w41010_s10.zip"
    assert tinitaly.license == "CC BY 4.0"


SOURCE = {
    "id": "dem-a",
    "kind": "dem",
    "url": "https://example.org/a.zip",
    "license": "CC BY 4.0",
    "attribution": "Someone",
    "crs": "EPSG:32632",
    "bounds": [0, 0, 10, 10],
}


@pytest.mark.parametrize(
    ("override", "message"),
    [
        ({"id": "Tile A"}, "kebab-case slug"),
        ({"kind": "lidar"}, "kind must be one of"),
        ({"url": "http://example.org/a.zip"}, "must be an https:// URL"),
        ({"url": "file:///etc/passwd"}, "must be an https:// URL"),
        ({"url": "https://example.org/"}, "ending with a file name"),
        ({"crs": "UTM32"}, "crs must look like"),
        ({"bounds": [0, 0, 10]}, "bounds must be"),
        ({"bounds": [10, 0, 0, 10]}, "bounds must be"),
        ({"bounds": [0, 0, True, 10]}, "bounds must be"),
        ({"license": ""}, "license must be a non-empty string"),
    ],
)
def test_invalid_sources_are_rejected(override: dict[str, object], message: str) -> None:
    with pytest.raises(ConfigError, match=message):
        parse_config({"crs": WORKING_CRS, "sources": [{**SOURCE, **override}]})


def test_duplicate_or_malformed_source_lists_are_rejected() -> None:
    with pytest.raises(ConfigError, match="Duplicate source id"):
        parse_config({"crs": WORKING_CRS, "sources": [SOURCE, SOURCE]})
    with pytest.raises(ConfigError, match="must be a list"):
        parse_config({"crs": WORKING_CRS, "sources": {}})
    with pytest.raises(ConfigError, match=r"sources\[0\] must be a table"):
        parse_config({"crs": WORKING_CRS, "sources": ["x"]})


@pytest.mark.parametrize(
    ("raw", "message"),
    [
        ({}, "'crs' must be 'EPSG:32633'"),
        ({"crs": "EPSG:4326"}, "'crs' must be 'EPSG:32633'"),
    ],
)
def test_invalid_configurations_are_rejected(raw: dict[str, object], message: str) -> None:
    with pytest.raises(ConfigError, match=message):
        parse_config(raw)


def test_missing_file_is_reported(tmp_path: Path) -> None:
    with pytest.raises(ConfigError, match="not found"):
        load_config(tmp_path / "missing.toml")


def test_malformed_toml_is_reported(tmp_path: Path) -> None:
    path = tmp_path / "broken.toml"
    path.write_text('crs = "EPSG:32633\n', encoding="utf-8")
    with pytest.raises(ConfigError, match="Invalid TOML"):
        load_config(path)


def _osm(**override: object) -> dict[str, object]:
    return {
        "id": "osm-test",
        "endpoint": "https://overpass.example/api/interpreter",
        "date": "2026-12-01T00:00:00Z",
        "license": "ODbL 1.0",
        "attribution": "© OpenStreetMap contributors",
    } | override


def test_the_osm_source_is_read() -> None:
    config = parse_config({"crs": "EPSG:32633", "osm": _osm()})
    assert config.osm is not None
    assert config.osm.date == "2026-12-01T00:00:00Z"
    assert config.osm.filename == "osm-test.json"
    assert parse_config({"crs": "EPSG:32633"}).osm is None


@pytest.mark.parametrize(
    ("osm", "message"),
    [
        ("not a table", "osm must be a table"),
        (_osm(id="Not A Slug"), "kebab-case"),
        (_osm(endpoint="http://overpass.example/api"), "https://"),
        (_osm(endpoint="https://overpass.example/api?data=x"), "without a query"),
        (_osm(date="2026-12-01"), "osm.date"),
        (_osm(license=""), "osm.license"),
    ],
)
def test_invalid_osm_sources_are_rejected(osm: object, message: str) -> None:
    with pytest.raises(ConfigError, match=message):
        parse_config({"crs": "EPSG:32633", "osm": osm})


def test_the_osm_id_cannot_repeat_a_source_id() -> None:
    with pytest.raises(ConfigError, match="Duplicate source id"):
        parse_config({"crs": "EPSG:32633", "sources": [SOURCE], "osm": _osm(id=SOURCE["id"])})
