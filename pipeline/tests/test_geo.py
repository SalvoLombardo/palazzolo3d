"""Conversioni di coordinate (ADR-0003), con i vettori condivisi con il motore TypeScript."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st

from palazzolo_pipeline.geo import (
    SceneOrigin,
    azimuth_to_direction,
    azimuth_to_yaw,
    lonlat_to_utm33,
    scene_to_utm,
    utm_to_scene,
)

VECTORS_PATH = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "geo-vectors.json"
VECTORS: dict[str, Any] = json.loads(VECTORS_PATH.read_text(encoding="utf-8"))
ORIGIN = SceneOrigin(**VECTORS["origin"])


@pytest.mark.parametrize("case", VECTORS["utmToScene"], ids=lambda case: case["name"])
def test_utm_to_scene_matches_shared_vectors(case: dict[str, Any]) -> None:
    assert utm_to_scene(ORIGIN, *case["utm"]) == pytest.approx(case["scene"], abs=1e-9)
    assert scene_to_utm(ORIGIN, *case["scene"]) == pytest.approx(case["utm"], abs=1e-9)


def test_north_of_the_origin_is_negative_z() -> None:
    # La convenzione più controintuitiva di ADR-0003, verificata esplicitamente.
    _, _, z = utm_to_scene(ORIGIN, ORIGIN.easting, ORIGIN.northing + 1, ORIGIN.elevation)
    assert z < 0


@pytest.mark.parametrize("case", VECTORS["azimuth"], ids=lambda case: str(case["azimuthDeg"]))
def test_azimuth_matches_shared_vectors(case: dict[str, Any]) -> None:
    assert azimuth_to_yaw(case["azimuthDeg"]) == pytest.approx(case["yawRad"], abs=1e-12)
    assert azimuth_to_direction(case["azimuthDeg"]) == pytest.approx(case["direction"], abs=1e-12)


# Coordinate entro ±20 km dall'origine: ben oltre l'area del progetto.
offsets = st.floats(min_value=-20_000, max_value=20_000, allow_nan=False)


@given(offsets, offsets, st.floats(min_value=-1_000, max_value=1_000, allow_nan=False))
def test_utm_scene_round_trip(de: float, dn: float, dh: float) -> None:
    utm = (ORIGIN.easting + de, ORIGIN.northing + dn, ORIGIN.elevation + dh)
    assert scene_to_utm(ORIGIN, *utm_to_scene(ORIGIN, *utm)) == pytest.approx(utm, abs=1e-6)


@given(st.floats(min_value=-3600, max_value=3600, allow_nan=False))
def test_yaw_is_normalized_and_rotates_north_onto_the_azimuth(azimuth: float) -> None:
    yaw = azimuth_to_yaw(azimuth)
    assert -math.pi < yaw <= math.pi
    # Il vettore "avanti" (0, 0, -1) ruotato di `yaw` attorno a Y deve coincidere con la
    # direzione dell'azimut: è ciò che farà il motore con `object.rotation.y = yaw`.
    rotated = (-math.sin(yaw), 0.0, -math.cos(yaw))
    assert rotated == pytest.approx(azimuth_to_direction(azimuth), abs=1e-9)


def test_lonlat_on_the_central_meridian_has_the_false_easting() -> None:
    # UTM 33N: meridiano centrale 15° E → Est = 500 000 m ("falso Est"); equatore → Nord 0.
    assert lonlat_to_utm33(15.0, 0.0) == pytest.approx((500_000.0, 0.0), abs=1e-6)


@given(
    st.floats(min_value=0.001, max_value=2.5, allow_nan=False),
    st.floats(min_value=36.0, max_value=38.0, allow_nan=False),
)
def test_lonlat_is_symmetric_around_the_central_meridian(delta: float, lat: float) -> None:
    east_e, east_n = lonlat_to_utm33(15.0 + delta, lat)
    west_e, west_n = lonlat_to_utm33(15.0 - delta, lat)
    assert east_e - 500_000 == pytest.approx(500_000 - west_e, abs=1e-6)
    assert east_n == pytest.approx(west_n, abs=1e-6)


def test_lonlat_uses_longitude_first() -> None:
    # Palazzolo Acreide (≈ 14,9° E, 37,06° N): Est poco a ovest del meridiano centrale,
    # Nord intorno a 4 100 km. Con l'ordine invertito i valori sarebbero assurdi.
    easting, northing = lonlat_to_utm33(14.9042656, 37.0617953)
    assert 490_000 < easting < 500_000
    assert 4_100_000 < northing < 4_103_000
