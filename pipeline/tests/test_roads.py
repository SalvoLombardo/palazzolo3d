"""Test delle strade drappeggiate sul terreno (M3.5).

Il terreno di prova è una piramide: quattro facce piane che si incontrano su crinali, il
caso in cui una strada campionata solo nei suoi vertici taglierebbe il terreno. La quota
attesa di ogni vertice si ricalcola qui in modo indipendente, cercando il triangolo del
terreno che lo contiene.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import numpy.typing as npt
import pytest
from shapely.geometry import LineString, Point, Polygon, mapping
from test_gltf import accessor, read_glb

from palazzolo_pipeline.buildings import to_wgs84
from palazzolo_pipeline.geo import SceneOrigin
from palazzolo_pipeline.roads import (
    ROAD_KINDS,
    ROAD_LIFT_M,
    ROAD_QUANTIZATION_M,
    Road,
    RoadLayerError,
    build_zone_roads,
    drape,
    load_roads,
    road_style,
    road_surfaces,
    zone_roads,
)
from palazzolo_pipeline.terrain.build import srgb_to_linear
from palazzolo_pipeline.terrain.mesh import TerrainMesh
from palazzolo_pipeline.world import UtmBounds

ORIGIN = SceneOrigin(easting=491_489.0, northing=4_101_732.0, elevation=670.0)
E, N = 491_400.0, 4_101_700.0  # angolo sud-ovest della piramide
SIDE, BASE, TOP = 40.0, 680.0, 688.0


def _pyramid() -> TerrainMesh:
    """Quattro triangoli attorno a un vertice centrale alto 8 m, più un triangolo di gonna."""
    utm = np.array(
        [
            [E, N, BASE],
            [E + SIDE, N, BASE],
            [E + SIDE, N + SIDE, BASE],
            [E, N + SIDE, BASE],
            [E + SIDE / 2, N + SIDE / 2, TOP],
            [E, N, BASE - 2],  # vertice della gonna: non deve ricevere strade
        ]
    )
    positions = np.column_stack(
        [utm[:, 0] - ORIGIN.easting, utm[:, 2] - ORIGIN.elevation, ORIGIN.northing - utm[:, 1]]
    ).astype(np.float32)
    normals = np.tile(np.array([0.0, 1.0, 0.0]), (6, 1))
    normals[:4] += [[-0.3, 0, 0.3], [0.3, 0, 0.3], [0.3, 0, -0.3], [-0.3, 0, -0.3]]
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    triangles = np.array([[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 5, 1]], np.uint32)
    return TerrainMesh(
        positions=positions,
        normals=normals.astype(np.float32),
        triangles=triangles,
        surface_vertices=5,
        surface_triangles=4,
        max_error=0.0,
    )


TERRAIN = _pyramid()


def _terrain_at(easting: float, northing: float) -> tuple[float, npt.NDArray[np.float64]]:
    """Quota e normale interpolata della mesh del terreno in un punto (ricerca indipendente)."""
    p = TERRAIN.positions.astype(np.float64)
    utm = np.column_stack(
        [p[:, 0] + ORIGIN.easting, ORIGIN.northing - p[:, 2], p[:, 1] + ORIGIN.elevation]
    )
    for triangle in TERRAIN.triangles[: TERRAIN.surface_triangles]:
        a, b, c = utm[triangle]
        matrix = np.array([[a[0], b[0], c[0]], [a[1], b[1], c[1]], [1, 1, 1]])
        weights = np.linalg.solve(matrix, [easting, northing, 1])
        if weights.min() >= -1e-6:
            normal = weights @ TERRAIN.normals[triangle].astype(np.float64)
            return float(weights @ utm[triangle][:, 2]), normal / np.linalg.norm(normal)
    raise AssertionError(f"({easting}, {northing}) is outside the terrain")


def _road(kind: str, width: float, *points: tuple[float, float], osm_id: str = "way/1") -> Road:
    return Road(osm_id, kind, width, LineString([(E + x, N + y) for x, y in points]))


# --- Tipi, larghezze, esclusioni ---------------------------------------------------------


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        ({"highway": "residential"}, ("carriageway", 5.0)),
        ({"highway": "secondary"}, ("carriageway", 7.0)),
        ({"highway": "steps"}, ("pedestrian", 2.5)),
        ({"highway": "path"}, ("path", 1.5)),
        ({"highway": "residential", "width": "3.5"}, ("carriageway", 3.5)),
        ({"highway": "residential", "width": "3,5 m"}, ("carriageway", 3.5)),
        ({"highway": "residential", "width": "100"}, ("carriageway", 5.0)),  # implausibile
        ({"highway": "residential", "width": "largo"}, ("carriageway", 5.0)),
        ({"highway": "residential", "bridge": "no"}, ("carriageway", 5.0)),
        ({"highway": "residential", "tunnel": "building_passage"}, ("carriageway", 5.0)),
        ({"highway": "residential", "tunnel": "yes"}, None),
        ({"highway": "residential", "bridge": "yes"}, None),
        ({"highway": "residential", "bridge": "viaduct"}, None),
        ({"highway": "services"}, None),  # un'area di servizio, non una strada
        ({}, None),
    ],
)
def test_the_style_depends_on_the_road_type(
    tags: dict[str, str], expected: tuple[str, float] | None
) -> None:
    assert road_style(tags) == expected


def test_the_kinds_have_distinct_colours_and_no_shared_types() -> None:
    types = [highway for kind in ROAD_KINDS for highway in kind.widths_m]
    assert len(types) == len(set(types))
    assert len({kind.color_srgb for kind in ROAD_KINDS}) == len(ROAD_KINDS)


# --- Lettura del GeoJSON -----------------------------------------------------------------


def _write(path: Path, features: list[dict[str, object]]) -> Path:
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    return path


def _feature(osm_id: str, line: LineString, **tags: str) -> dict[str, object]:
    return {
        "type": "Feature",
        "id": osm_id,
        "geometry": mapping(to_wgs84(line)),
        "properties": {"osm_id": osm_id, "tags": tags},
    }


def test_roads_are_read_in_meters_and_unwanted_ones_skipped(tmp_path: Path) -> None:
    street = LineString([(E, N), (E + 30, N)])
    ring = LineString([(E, N), (E + 10, N), (E + 10, N + 10), (E, N + 10), (E, N)])
    path = _write(
        tmp_path / "roads.geojson",
        [
            _feature("way/1", street, highway="residential"),
            _feature("way/2", street, highway="residential", bridge="yes"),
            _feature("way/3", ring, highway="pedestrian", area="yes"),
            _feature("way/4", street, highway="motorway_link_unknown"),
        ],
    )
    roads = load_roads(path)

    assert [road.osm_id for road in roads] == ["way/1", "way/3"]
    assert roads[0].geometry.length == pytest.approx(30.0, rel=1e-6)
    # Un'area pedonale resta una superficie: l'area della piazza, non un anello di 5 m.
    assert isinstance(roads[1].geometry, Polygon)
    assert roads[1].geometry.area == pytest.approx(100.0, rel=1e-5)


def test_an_inconsistent_file_is_reported(tmp_path: Path) -> None:
    broken = _feature("way/1", LineString([(E, N), (E + 1, N)]))
    broken["properties"] = {"osm_id": "way/1"}
    with pytest.raises(RoadLayerError, match="lacks osm_id or tags"):
        load_roads(_write(tmp_path / "r.geojson", [broken]))
    (tmp_path / "bad.geojson").write_text("{")
    with pytest.raises(RoadLayerError, match="cannot read"):
        load_roads(tmp_path / "bad.geojson")


# --- Superfici senza sovrapposizioni -----------------------------------------------------


def test_a_ribbon_is_the_line_widened_with_round_ends() -> None:
    surfaces = road_surfaces([_road("carriageway", 4.0, (5, 20), (35, 20))])
    # 30 m x 4 m più due semicerchi di raggio 2 m (approssimati da poligoni: poco meno di π r²).
    assert surfaces["carriageway"].area == pytest.approx(30 * 4 + np.pi * 4, rel=0.02)


def test_kinds_never_overlap_and_the_more_important_one_wins() -> None:
    roads = [
        _road("carriageway", 5.0, (5, 20), (35, 20)),
        _road("pedestrian", 4.0, (20, 5), (20, 35)),  # incrocia la carreggiata
        _road("pedestrian", 2.0, (5, 22), (35, 22)),  # marciapiede dentro la carreggiata
    ]
    surfaces = road_surfaces(roads)

    carriageway, pedestrian = surfaces["carriageway"], surfaces["pedestrian"]
    assert carriageway.intersection(pedestrian).area == pytest.approx(0.0, abs=1e-6)
    # La carreggiata resta intera; il pedonale perde l'incrocio e il marciapiede sovrapposto.
    assert carriageway.area == pytest.approx(road_surfaces(roads[:1])["carriageway"].area)
    assert not pedestrian.contains(Point(E + 20, N + 20))
    assert pedestrian.contains(Point(E + 20, N + 30))


# --- Drappeggio sul terreno --------------------------------------------------------------


def _draped(roads: list[Road]) -> tuple[npt.NDArray[np.float64], npt.NDArray[np.float64]]:
    mesh = drape(road_surfaces(roads), TERRAIN, ORIGIN)
    assert mesh is not None
    p = mesh.positions.astype(np.float64)
    utm = np.column_stack(
        [p[:, 0] + ORIGIN.easting, ORIGIN.northing - p[:, 2], p[:, 1] + ORIGIN.elevation]
    )
    return utm, mesh.normals.astype(np.float64)


CROSSING = [  # attraversa il crinale e il vertice della piramide, in diagonale
    _road("carriageway", 5.0, (2, 6), (38, 30)),
    _road("pedestrian", 3.0, (20, 2), (20, 38)),
]


def test_every_road_vertex_is_exactly_the_lift_above_the_terrain_mesh() -> None:
    utm, _ = _draped(CROSSING)
    for easting, northing, height in utm:
        ground, _ = _terrain_at(easting, northing)
        assert height == pytest.approx(ground + ROAD_LIFT_M, abs=1e-3)


def test_every_road_triangle_lies_on_a_single_terrain_triangle() -> None:
    # Se un triangolo della strada scavalcasse un crinale, il suo baricentro starebbe sotto
    # o sopra la superficie: sul piano di un solo triangolo del terreno resta a +0,2 m.
    utm, _ = _draped(CROSSING)
    for triangle in utm.reshape(-1, 3, 3):
        centre = triangle.mean(axis=0)
        ground, _ = _terrain_at(centre[0], centre[1])
        assert centre[2] == pytest.approx(ground + ROAD_LIFT_M, abs=1e-3)


def test_the_draped_area_is_the_road_surface_inside_the_terrain() -> None:
    surfaces = road_surfaces(CROSSING)
    utm, _ = _draped(CROSSING)
    area = 0.0
    for a, b, c in utm.reshape(-1, 3, 3)[:, :, :2]:
        (ux, uy), (vx, vy) = b - a, c - a
        area += 0.5 * float(ux * vy - uy * vx)
    terrain = Polygon([(E, N), (E + SIDE, N), (E + SIDE, N + SIDE), (E, N + SIDE)])
    expected = sum(surface.intersection(terrain).area for surface in surfaces.values())
    # Area con segno: positiva = tutti i triangoli antiorari visti dall'alto.
    assert area == pytest.approx(expected, rel=1e-6)


def test_normals_follow_the_terrain_and_point_up() -> None:
    utm, normals = _draped(CROSSING)
    for (easting, northing, _), normal in zip(utm, normals, strict=True):
        _, expected = _terrain_at(easting, northing)
        assert normal == pytest.approx(expected, abs=1e-5)
        assert normal[1] > 0


def test_each_kind_has_its_colour() -> None:
    mesh = drape(road_surfaces(CROSSING), TERRAIN, ORIGIN)
    assert mesh is not None
    expected = {
        tuple(round(srgb_to_linear(channel), 5) for channel in kind.color_srgb)
        for kind in ROAD_KINDS[:2]
    }
    assert {tuple(np.round(color, 5)) for color in mesh.colors.astype(np.float64)} == expected


def test_roads_outside_the_terrain_give_nothing() -> None:
    far = [_road("carriageway", 5.0, (100, 100), (150, 100))]
    assert drape(road_surfaces(far), TERRAIN, ORIGIN) is None
    assert drape({}, TERRAIN, ORIGIN) is None


# --- Zone e GLB --------------------------------------------------------------------------


def test_only_roads_that_can_reach_the_zone_are_kept() -> None:
    zone = UtmBounds(E, N, E + SIDE, N + SIDE)
    near = _road("carriageway", 5.0, (-4, 20), (-50, 20), osm_id="way/near")  # 4 m fuori
    far = _road("carriageway", 5.0, (-20, 20), (-50, 20), osm_id="way/far")
    assert [road.osm_id for road in zone_roads([near, far], zone)] == ["way/near"]


def test_the_zone_glb_has_one_quantized_mesh_with_vertex_colours() -> None:
    layer = build_zone_roads(CROSSING, TERRAIN, "test", ORIGIN)
    assert layer is not None
    document, binary = read_glb(layer.data)

    [mesh] = document["meshes"]
    assert mesh["name"] == "roads-test"
    [primitive] = mesh["primitives"]  # una draw call per zona
    assert document["extensionsRequired"] == ["KHR_mesh_quantization"]
    assert layer.triangles == document["accessors"][primitive["indices"]]["count"] // 3
    color_spec = document["accessors"][primitive["attributes"]["COLOR_0"]]
    assert (color_spec["componentType"], color_spec["normalized"]) == (5121, True)
    colors = accessor(document, binary, primitive["attributes"]["COLOR_0"])
    assert colors.shape[1] == 4 and set(colors[:, 3].tolist()) == {255}

    node = document["nodes"][0]
    values = accessor(document, binary, primitive["attributes"]["POSITION"])
    restored = np.asarray(node["translation"]) + values * ROAD_QUANTIZATION_M
    np.testing.assert_allclose(restored, layer.positions, atol=1e-9)


def test_a_zone_without_roads_has_no_layer() -> None:
    assert build_zone_roads([], TERRAIN, "empty", ORIGIN) is None
