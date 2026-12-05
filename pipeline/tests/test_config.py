"""Test della lettura e convalida della configurazione."""

from __future__ import annotations

from pathlib import Path

import pytest

from palazzolo_pipeline.cli import DEFAULT_CONFIG
from palazzolo_pipeline.config import WORKING_CRS, ConfigError, load_config, parse_config


def test_the_repository_configuration_is_valid() -> None:
    assert load_config(DEFAULT_CONFIG).crs == WORKING_CRS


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
