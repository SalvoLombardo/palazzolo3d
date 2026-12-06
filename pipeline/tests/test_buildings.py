"""Test di impronte e altezze degli edifici (M3.2).

Le impronte sono costruite direttamente in metri, attorno a un punto UTM qualunque del
centro: così ogni misura del test (lati, aree, tolleranze) si legge in metri.
"""

from __future__ import annotations

import pytest
import shapely
from shapely.geometry import MultiPolygon, Point, Polygon

from palazzolo_pipeline.buildings import (
    DEFAULT_HEIGHTS_M,
    LEVEL_HEIGHT_M,
    MIN_AREA_M2,
    BuildingHeight,
    building_height,
    clean_footprint,
    to_utm,
    to_wgs84,
)

E, N = 491_500.0, 4_101_700.0


def _square(x: float, y: float, side: float) -> list[tuple[float, float]]:
    return [
        (E + x, N + y),
        (E + x + side, N + y),
        (E + x + side, N + y + side),
        (E + x, N + y + side),
    ]


def _is_counterclockwise(ring: object) -> bool:
    return bool(shapely.LinearRing(ring).is_ccw)  # type: ignore[arg-type]


# --- Impronte (M3.2.1) -------------------------------------------------------------------


def test_a_valid_footprint_keeps_its_shape_and_turns_counterclockwise() -> None:
    clockwise = Polygon(_square(0, 0, 10)[::-1])
    cleaned = clean_footprint(clockwise)

    assert isinstance(cleaned, Polygon)
    assert cleaned.area == pytest.approx(100.0)
    assert _is_counterclockwise(cleaned.exterior)


def test_a_self_intersecting_bowtie_becomes_two_valid_triangles() -> None:
    # Il "papillon": l'anello passa da (0,0) a (10,10), poi (10,0), (0,10): i lati si incrociano.
    bowtie = Polygon([(E, N), (E + 10, N + 10), (E + 10, N), (E, N + 10)])
    assert not bowtie.is_valid

    cleaned = clean_footprint(bowtie)

    assert isinstance(cleaned, MultiPolygon)
    assert cleaned.is_valid
    assert [round(part.area, 6) for part in cleaned.geoms] == [25.0, 25.0]
    assert all(_is_counterclockwise(part.exterior) for part in cleaned.geoms)


def test_repeated_and_aligned_nodes_are_removed() -> None:
    a, b, c, d = _square(0, 0, 10)
    midpoint = (E + 5, N)  # sul lato inferiore: non cambia la forma
    footprint = Polygon([a, a, midpoint, b, b, c, d, d])

    cleaned = clean_footprint(footprint)

    assert isinstance(cleaned, Polygon)
    assert len(cleaned.exterior.coords) == 5  # 4 angoli + chiusura
    assert cleaned.area == pytest.approx(100.0)


def test_a_courtyard_stays_a_clockwise_hole() -> None:
    palace = Polygon(_square(0, 0, 30), [_square(10, 10, 10)])
    cleaned = clean_footprint(palace)

    assert isinstance(cleaned, Polygon)
    [courtyard] = cleaned.interiors
    assert not _is_counterclockwise(courtyard)
    assert cleaned.area == pytest.approx(800.0)
    assert not cleaned.contains(Point(E + 15, N + 15))


def test_a_tiny_spike_is_simplified_away() -> None:
    a, b, c, d = _square(0, 0, 10)
    # Una punta di 5 cm sul lato superiore, percorso da est a ovest: un errore di disegno,
    # sotto la tolleranza.
    spike = [(E + 5.02, N + 10), (E + 5.01, N + 10.05), (E + 5, N + 10)]
    cleaned = clean_footprint(Polygon([a, b, c, *spike, d]))

    assert isinstance(cleaned, Polygon)
    assert len(cleaned.exterior.coords) == 5
    assert cleaned.area == pytest.approx(100.0, abs=0.01)


def test_tiny_holes_and_parts_are_dropped() -> None:
    house = Polygon(_square(0, 0, 10), [_square(4, 4, 1)])  # un "cortile" di 1 m²
    sliver = Polygon(_square(20, 0, 1))  # un frammento di 1 m²
    cleaned = clean_footprint(MultiPolygon([house, sliver]))

    assert isinstance(cleaned, Polygon)
    assert list(cleaned.interiors) == []
    assert cleaned.area == pytest.approx(100.0)
    assert MIN_AREA_M2 == 2.0


def test_nothing_is_left_from_a_footprint_smaller_than_the_minimum_area() -> None:
    assert clean_footprint(Polygon(_square(0, 0, 1))) is None


def test_a_collapsed_ring_is_dropped() -> None:
    # Tutti i nodi su una retta: un "edificio" senza area.
    line = Polygon([(E, N), (E + 5, N), (E + 10, N), (E + 5, N)])
    assert clean_footprint(line) is None


def test_coordinates_go_to_utm_and_back_without_drift() -> None:
    lonlat = Polygon([(14.9, 37.06), (14.9001, 37.06), (14.9001, 37.0601), (14.9, 37.0601)])
    utm = to_utm(lonlat)

    # Un quadrato di 0,0001° vicino a 37° N: circa 8,9 per 11,1 m.
    assert 95 < utm.area < 104
    back = to_wgs84(utm)
    assert shapely.equals_exact(back, lonlat, tolerance=1e-9)


# --- Altezze (M3.2.2) --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({"building": "yes", "height": "12"}, BuildingHeight(12.0, "height")),
        ({"building": "yes", "height": "12.5 m"}, BuildingHeight(12.5, "height")),
        ({"building": "yes", "height": "12,5"}, BuildingHeight(12.5, "height")),
        # `height` vince sui piani.
        ({"building": "yes", "height": "9", "building:levels": "5"}, BuildingHeight(9.0, "height")),
        ({"building": "yes", "building:levels": "3"}, BuildingHeight(9.9, "building:levels")),
        (
            {"building": "yes", "building:levels": "2", "roof:levels": "1"},
            BuildingHeight(9.9, "building:levels"),
        ),
        ({"building": "church"}, BuildingHeight(15.0, "default:church")),
        ({"building": "shed"}, BuildingHeight(2.5, "default:shed")),
        ({"building": "house"}, BuildingHeight(6.6, "default")),
        ({"building": "yes"}, BuildingHeight(6.6, "default")),
        ({}, BuildingHeight(6.6, "default")),
        # Valori assurdi o illeggibili: si passa alla regola successiva.
        (
            {"building": "yes", "height": "alto", "building:levels": "2"},
            BuildingHeight(6.6, "building:levels"),
        ),
        ({"building": "yes", "height": "0"}, BuildingHeight(6.6, "default")),
        ({"building": "yes", "height": "-3"}, BuildingHeight(6.6, "default")),
        ({"building": "church", "height": "1200"}, BuildingHeight(15.0, "default:church")),
        ({"building": "yes", "building:levels": "40"}, BuildingHeight(6.6, "default")),
        (
            {"building": "yes", "building:levels": "2", "roof:levels": "99"},
            BuildingHeight(6.6, "default"),
        ),
    ],
)
def test_the_height_follows_the_priority_and_records_its_source(
    tags: dict[str, str], expected: BuildingHeight
) -> None:
    assert building_height(tags) == expected


def test_the_defaults_are_plausible() -> None:
    assert LEVEL_HEIGHT_M == 3.3
    assert all(2.0 <= height <= 30.0 for height in DEFAULT_HEIGHTS_M.values())
