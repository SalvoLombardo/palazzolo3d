"""Test della lettura e convalida della configurazione."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from palazzolo_pipeline.cli import DEFAULT_CONFIG
from palazzolo_pipeline.config import WORKING_CRS, ConfigError, load_config, parse_config


def test_the_repository_configuration_is_valid() -> None:
    config = load_config(DEFAULT_CONFIG)
    assert config.crs == WORKING_CRS
    assert [zone.id for zone in config.zones] == [
        "piazza-del-popolo",
        "piazza-san-paolo",
        "corso-vittorio-emanuele",
    ]


def test_zone_lookup_returns_the_zone() -> None:
    config = parse_config({"crs": WORKING_CRS, "zones": [{"id": "a"}, {"id": "b"}]})
    assert config.zone("b").id == "b"


def test_zone_lookup_fails_with_the_list_of_known_zones() -> None:
    config = parse_config({"crs": WORKING_CRS, "zones": [{"id": "a"}]})
    with pytest.raises(ConfigError, match=re.escape("Unknown zone 'x'. Known zones: a")):
        config.zone("x")


@pytest.mark.parametrize(
    ("raw", "message"),
    [
        ({"zones": [{"id": "a"}]}, "'crs' must be 'EPSG:32633'"),
        ({"crs": "EPSG:4326", "zones": [{"id": "a"}]}, "'crs' must be 'EPSG:32633'"),
        ({"crs": WORKING_CRS}, "'zones' must be a non-empty list"),
        ({"crs": WORKING_CRS, "zones": []}, "'zones' must be a non-empty list"),
        ({"crs": WORKING_CRS, "zones": ["a"]}, r"zones\[0\] must be a table"),
        ({"crs": WORKING_CRS, "zones": [{"id": "Piazza Popolo"}]}, "kebab-case slug"),
        ({"crs": WORKING_CRS, "zones": [{}]}, "kebab-case slug"),
        ({"crs": WORKING_CRS, "zones": [{"id": "a"}, {"id": "a"}]}, "Duplicate zone id 'a'"),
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
