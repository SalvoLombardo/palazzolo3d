"""Test del layer degli edifici di una zona (M3.3).

Il raster di lavoro è un piano noto scritto su disco con lo stesso formato di `prepare`; il
GLB prodotto viene riletto con il lettore indipendente di `test_gltf`.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from shapely.geometry import Polygon, mapping
from test_gltf import accessor, read_glb

from palazzolo_pipeline.building_layer import (
    BUILDING_ID_ATTRIBUTE,
    BUILDING_QUANTIZATION_M,
    BuildingFootprint,
    BuildingLayerError,
    build_zone_buildings,
    load_footprints,
    zone_footprints,
)
from palazzolo_pipeline.buildings import to_wgs84
from palazzolo_pipeline.extrusion import FOUNDATION_M
from palazzolo_pipeline.geo import SceneOrigin
from palazzolo_pipeline.terrain.raster import NodeGrid, write_raster
from palazzolo_pipeline.world import UtmBounds

ORIGIN = SceneOrigin(easting=491_489.0, northing=4_101_732.0, elevation=670.0)
GRID = NodeGrid(west=491_400.0, north=4_101_800.0, width=21, height=21, cell=10.0)
E, N = 491_450.0, 4_101_700.0
GROUND = 680.0


def _square(x: float, y: float, side: float) -> Polygon:
    return Polygon(
        [(E + x, N + y), (E + x + side, N + y), (E + x + side, N + y + side), (E + x, N + y + side)]
    )


def _building(osm_id: str, footprint: Polygon, height: float = 6.6) -> BuildingFootprint:
    return BuildingFootprint(osm_id, footprint, height)


@pytest.fixture
def flat_raster(tmp_path: Path) -> Path:
    path = tmp_path / "zone.tif"
    write_raster(path, np.full((GRID.height, GRID.width), GROUND, dtype=np.float32), GRID)
    return path


# --- Lettura del GeoJSON -----------------------------------------------------------------


def _geojson(path: Path, features: list[dict[str, object]]) -> Path:
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    return path


def _feature(osm_id: str, footprint: Polygon, height: object = 6.6) -> dict[str, object]:
    return {
        "type": "Feature",
        "id": osm_id,
        "geometry": mapping(to_wgs84(footprint)),
        "properties": {"osm_id": osm_id, "height_m": height},
    }


def test_footprints_are_read_back_in_meters_and_in_order(tmp_path: Path) -> None:
    first, second = _square(0, 0, 10), _square(20, 0, 5)
    path = _geojson(tmp_path / "b.geojson", [_feature("way/1", first), _feature("way/2", second)])

    footprints = load_footprints(path)

    assert [b.osm_id for b in footprints] == ["way/1", "way/2"]
    assert footprints[0].footprint.area == pytest.approx(100.0, rel=1e-6)
    assert footprints[1].footprint.centroid.x == pytest.approx(E + 22.5, abs=1e-3)
    assert footprints[0].height == 6.6


@pytest.mark.parametrize("height", [None, 0, -2, "alto"])
def test_a_feature_without_a_usable_height_is_rejected(tmp_path: Path, height: object) -> None:
    path = _geojson(tmp_path / "b.geojson", [_feature("way/1", _square(0, 0, 10), height)])
    with pytest.raises(BuildingLayerError, match="lacks osm_id or height_m"):
        load_footprints(path)


def test_an_unreadable_file_is_reported(tmp_path: Path) -> None:
    (tmp_path / "b.geojson").write_text("{not json")
    with pytest.raises(BuildingLayerError, match="cannot read"):
        load_footprints(tmp_path / "b.geojson")


# --- Assegnazione alle zone --------------------------------------------------------------


def test_a_building_belongs_to_the_zone_that_holds_its_centroid() -> None:
    zone = UtmBounds(E, N, E + 50, N + 50)
    inside = _building("way/1", _square(10, 10, 10))
    # Sporge oltre il bordo, ma il baricentro è dentro: resta nella zona.
    straddling = _building("way/2", _square(45, 10, 8))
    outside = _building("way/3", _square(60, 10, 10))

    assert zone_footprints([inside, straddling, outside], zone) == [inside, straddling]


def test_a_centroid_on_a_shared_edge_goes_to_one_zone_only() -> None:
    west, east = UtmBounds(E - 50, N, E, N + 50), UtmBounds(E, N, E + 50, N + 50)
    on_the_edge = _building("way/1", _square(-5, 10, 10))  # baricentro a Est = E
    assert on_the_edge.footprint.centroid.x == pytest.approx(E)

    assert zone_footprints([on_the_edge], west) == []
    assert zone_footprints([on_the_edge], east) == [on_the_edge]


# --- GLB della zona ----------------------------------------------------------------------


def test_a_zone_without_buildings_has_no_layer(flat_raster: Path) -> None:
    assert build_zone_buildings([], flat_raster, "empty", ORIGIN) is None


def test_the_zone_glb_has_one_quantized_mesh_with_building_ids(flat_raster: Path) -> None:
    buildings = [_building("way/1", _square(0, 0, 10)), _building("way/7", _square(20, 0, 10))]
    built = build_zone_buildings(buildings, flat_raster, "test", ORIGIN)
    assert built is not None

    document, binary = read_glb(built.data)
    [gltf_mesh] = document["meshes"]
    assert gltf_mesh["name"] == "buildings-test"
    assert gltf_mesh["extras"] == {"buildingIds": ["way/1", "way/7"]}
    assert len(gltf_mesh["primitives"]) == 1  # una draw call per zona
    primitive = gltf_mesh["primitives"][0]
    assert built.triangles == document["accessors"][primitive["indices"]]["count"] // 3

    # Posizioni al centimetro (M3.4): ciò che la GPU vedrà sono le posizioni del layer.
    assert document["extensionsRequired"] == ["KHR_mesh_quantization"]
    node = document["nodes"][0]
    assert node["scale"] == [BUILDING_QUANTIZATION_M] * 3
    values = accessor(document, binary, primitive["attributes"]["POSITION"])
    restored = np.asarray(node["translation"]) + values * BUILDING_QUANTIZATION_M
    np.testing.assert_allclose(restored, built.positions, atol=1e-9)

    ids = accessor(document, binary, primitive["attributes"][BUILDING_ID_ATTRIBUTE]).ravel()
    assert sorted(set(ids.tolist())) == [0.0, 1.0]
    # Ogni indice punta all'edificio giusto: i vertici dell'edificio 1 stanno a est (x maggiore).
    assert restored[ids == 1][:, 0].min() > restored[ids == 0][:, 0].max()


def test_the_base_is_below_the_ground_and_the_roof_at_the_height(flat_raster: Path) -> None:
    built = build_zone_buildings(
        [_building("way/1", _square(0, 0, 10), 9.9)], flat_raster, "t", ORIGIN
    )
    assert built is not None
    # Entro mezzo centimetro: il passo della quantizzazione.
    heights = built.positions[:, 1] + ORIGIN.elevation
    assert heights.min() == pytest.approx(GROUND - FOUNDATION_M, abs=0.005)
    assert heights.max() == pytest.approx(GROUND + 9.9, abs=0.005)
