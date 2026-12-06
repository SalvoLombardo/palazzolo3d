"""Test dell'estrusione degli edifici (M3.3).

Il terreno è un piano inclinato noto, campionato su una griglia vera: l'interpolazione
bilineare di un piano è esatta, quindi ogni quota attesa si calcola a mano.
"""

from __future__ import annotations

from collections import Counter

import numpy as np
import numpy.typing as npt
import pytest
from shapely.geometry import MultiPolygon, Point, Polygon

from palazzolo_pipeline.buildings import Footprint
from palazzolo_pipeline.extrusion import (
    FOUNDATION_M,
    MIN_EXPOSED_M,
    GroundSampler,
    SolidMesh,
    building_levels,
    extrude,
    footprint_vertices,
)
from palazzolo_pipeline.geo import SceneOrigin, utm_to_scene
from palazzolo_pipeline.terrain.raster import NodeGrid

ORIGIN = SceneOrigin(easting=491_489.0, northing=4_101_732.0, elevation=670.0)
GRID = NodeGrid(west=491_400.0, north=4_101_800.0, width=21, height=21, cell=10.0)
E, N = 491_450.0, 4_101_700.0  # dentro la griglia


def _plane(slope_east: float, slope_north: float, base: float = 680.0) -> GroundSampler:
    rows, cols = np.mgrid[0 : GRID.height, 0 : GRID.width]
    eastings = GRID.west + cols * GRID.cell
    northings = GRID.north - rows * GRID.cell
    elevations = base + slope_east * (eastings - E) + slope_north * (northings - N)
    return GroundSampler(elevations.astype(np.float32), GRID)


def _square(x: float, y: float, side: float) -> list[tuple[float, float]]:
    return [
        (E + x, N + y),
        (E + x + side, N + y),
        (E + x + side, N + y + side),
        (E + x, N + y + side),
    ]


L_SHAPE = Polygon(
    [(E, N), (E + 20, N), (E + 20, N + 8), (E + 8, N + 8), (E + 8, N + 20), (E, N + 20)]
)
COURTYARD = Polygon(_square(0, 0, 30), [_square(10, 10, 10)])
TWO_PARTS = MultiPolygon([Polygon(_square(0, 0, 10)), Polygon(_square(20, 0, 10))])
FOOTPRINTS: dict[str, Footprint] = {
    "square": Polygon(_square(0, 0, 10)),
    "L": L_SHAPE,
    "courtyard": COURTYARD,
    "two parts": TWO_PARTS,
}


# --- Suolo e quote -----------------------------------------------------------------------


def test_the_ground_is_sampled_bilinearly_and_exactly_on_a_plane() -> None:
    ground = _plane(0.1, -0.05)
    points = np.array([[E, N], [E + 3.7, N - 12.2], [E + 41.0, N + 9.5]])
    expected = 680.0 + 0.1 * (points[:, 0] - E) - 0.05 * (points[:, 1] - N)
    assert ground.at(points) == pytest.approx(expected, abs=1e-4)


def test_the_raster_nodes_inside_a_footprint_are_found() -> None:
    ground = _plane(0, 0)
    # Il quadrato da (E+5, N+5) a (E+35, N+35) contiene i nodi a E+10, +20, +30 (per lato).
    inside = ground.nodes_inside(Polygon(_square(5, 5, 30)))
    assert len(inside) == 9
    assert ground.nodes_inside(Polygon(_square(1, 1, 3))).shape == (0, 2)


def test_on_flat_ground_the_roof_is_at_ground_plus_height() -> None:
    levels = building_levels(Polygon(_square(0, 0, 10)), 6.6, _plane(0, 0))
    assert levels.ground_min == pytest.approx(680.0)
    assert levels.base == pytest.approx(680.0 - FOUNDATION_M)
    assert levels.top == pytest.approx(686.6)


def test_on_a_slope_the_base_is_below_the_ground_at_every_vertex() -> None:
    ground = _plane(0.2, 0.1)  # 20% verso est, 10% verso nord: un pendio forte
    footprint = L_SHAPE
    levels = building_levels(footprint, 6.6, ground)

    vertex_heights = ground.at(footprint_vertices(footprint))
    assert np.all(levels.base <= vertex_heights - FOUNDATION_M + 1e-9)
    assert levels.ground_min == pytest.approx(vertex_heights.min())
    # Il punto più alto della L è l'angolo (20, 8): 20 m al 20% più 8 m al 10% = 4,8 m sopra
    # il più basso. Con 6,6 m di altezza il tetto starebbe solo 1,8 m sopra il suolo a monte:
    # vale la regola dei 2,5 m sopra il punto più alto.
    assert levels.ground_max - levels.ground_min == pytest.approx(4.8)
    assert levels.top == pytest.approx(levels.ground_max + MIN_EXPOSED_M)


def test_a_dip_inside_the_footprint_lowers_the_base() -> None:
    elevations = np.full((GRID.height, GRID.width), 680.0, dtype=np.float32)
    elevations[10, 6] = 676.0  # nodo (E+10, N+0)... un avvallamento dentro l'impronta
    ground = GroundSampler(elevations, GRID)
    footprint = Polygon(_square(5, -5, 10))
    assert ground.nodes_inside(footprint).tolist() == [[E + 10, N]]

    levels = building_levels(footprint, 6.6, ground)
    assert levels.ground_min == pytest.approx(676.0)


# --- Mesh --------------------------------------------------------------------------------


def _welded_edges(mesh: SolidMesh) -> Counter[tuple[tuple[float, ...], tuple[float, ...]]]:
    """Spigoli orientati dei triangoli, con i vertici identificati per posizione."""
    keys = [tuple(np.round(p, 3)) for p in mesh.positions.astype(np.float64)]
    edges: Counter[tuple[tuple[float, ...], tuple[float, ...]]] = Counter()
    for a, b, c in mesh.triangles:
        for u, v in ((a, b), (b, c), (c, a)):
            edges[(keys[u], keys[v])] += 1
    return edges


def _volume(mesh: SolidMesh) -> float:
    """Volume con il teorema della divergenza: somma dei tetraedri origine-triangolo."""
    p = mesh.positions.astype(np.float64)
    a, b, c = p[mesh.triangles[:, 0]], p[mesh.triangles[:, 1]], p[mesh.triangles[:, 2]]
    return float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6.0)


@pytest.mark.parametrize("name", list(FOOTPRINTS))
def test_every_solid_is_closed_with_consistent_orientation(name: str) -> None:
    footprint = FOOTPRINTS[name]
    mesh = extrude(footprint, building_levels(footprint, 6.6, _plane(0, 0)), ORIGIN, 0)

    edges = _welded_edges(mesh)
    # Chiuso e orientato: ogni spigolo compare una volta in un verso e una nell'altro.
    for (u, v), count in edges.items():
        assert count == 1, (name, u, v)
        assert edges[(v, u)] == 1, (name, u, v)


@pytest.mark.parametrize("name", list(FOOTPRINTS))
def test_the_volume_is_the_footprint_area_times_the_wall_height(name: str) -> None:
    footprint = FOOTPRINTS[name]
    levels = building_levels(footprint, 6.6, _plane(0, 0))
    mesh = extrude(footprint, levels, ORIGIN, 0)
    # Volume positivo = normali verso l'esterno (triangoli antiorari visti da fuori).
    assert _volume(mesh) == pytest.approx(footprint.area * (levels.top - levels.base), rel=1e-4)


def test_normals_point_out_of_the_building_and_match_the_winding() -> None:
    footprint = COURTYARD
    mesh = extrude(footprint, building_levels(footprint, 6.6, _plane(0, 0)), ORIGIN, 0)
    p = mesh.positions.astype(np.float64)
    for a, b, c in mesh.triangles:
        normal = mesh.normals[a].astype(np.float64)
        assert np.linalg.norm(normal) == pytest.approx(1.0, abs=1e-6)
        face = np.cross(p[b] - p[a], p[c] - p[a])
        assert np.dot(face, normal) > 0  # antiorario visto dal lato della normale
        if abs(normal[1]) < 0.5:  # una parete: un passo lungo la normale esce dall'edificio
            centre = (p[a] + p[b] + p[c]) / 3 + normal * 0.5
            easting, northing = centre[0] + ORIGIN.easting, ORIGIN.northing - centre[2]
            assert not footprint.contains(Point(easting, northing))


def test_vertices_are_in_scene_coordinates_and_carry_the_building_index() -> None:
    footprint = Polygon(_square(0, 0, 10))
    levels = building_levels(footprint, 6.6, _plane(0, 0))
    mesh = extrude(footprint, levels, ORIGIN, building_index=42)

    expected_corner = utm_to_scene(ORIGIN, E, N, levels.top)
    corners = {tuple(np.round(p, 3)) for p in mesh.positions.astype(np.float64)}
    assert tuple(np.round(expected_corner, 3)) in corners
    assert set(mesh.building_ids.tolist()) == {42.0}
    # Pareti (4 lati, 2 triangoli ciascuno) più tetto e fondo (2 triangoli ciascuno).
    assert len(mesh.triangles) == 12


def test_meshes_are_concatenated_with_shifted_indices() -> None:
    ground = _plane(0, 0)
    first = Polygon(_square(0, 0, 10))
    second = Polygon(_square(20, 0, 10))
    a = extrude(first, building_levels(first, 6.6, ground), ORIGIN, 0)
    b = extrude(second, building_levels(second, 6.6, ground), ORIGIN, 1)

    both = SolidMesh.concatenate([a, b])

    assert len(both.positions) == len(a.positions) + len(b.positions)
    assert both.triangles[len(a.triangles)].min() >= len(a.positions)
    assert both.triangles.max() == len(both.positions) - 1
    ids: npt.NDArray[np.float32] = both.building_ids
    assert sorted(set(ids.tolist())) == [0.0, 1.0]
    assert _volume(both) == pytest.approx(_volume(a) + _volume(b))
