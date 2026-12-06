"""Mesh TIN del terreno con gonne (M2.3.2).

Le quote vengono da funzioni analitiche campionate sulle griglie vere delle zone: si conosce
la superficie esatta e si controlla la mesh con un calcolo indipendente da scipy.
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import numpy.typing as npt
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from hypothesis.extra.numpy import arrays

from palazzolo_pipeline.terrain.mesh import (
    MeshError,
    TerrainMesh,
    adaptive_tin,
    build_terrain_mesh,
)
from palazzolo_pipeline.terrain.raster import NodeGrid, zone_grid
from palazzolo_pipeline.world import REPO_ROOT, UtmBounds, load_world

WORLD = load_world(REPO_ROOT / "content" / "world.json")
ORIGIN = WORLD.origin

type Terrain = Callable[[npt.NDArray[np.float64], npt.NDArray[np.float64]], npt.ArrayLike]


def hills(e: npt.NDArray[np.float64], n: npt.NDArray[np.float64]) -> npt.ArrayLike:
    """Pendio, una collina e ondulazioni: abbastanza irregolare da richiedere vertici interni."""
    hill = 25 * np.exp(-((e - 491_420) ** 2 + (n - 4_101_700) ** 2) / (2 * 70**2))
    return np.asarray(640 + 0.04 * (e - 491_000) + hill + 2 * np.sin(e / 37) * np.cos(n / 23))


def plane(e: npt.NDArray[np.float64], n: npt.NDArray[np.float64]) -> npt.ArrayLike:
    return 600 + 0.1 * (e - 491_000) - 0.05 * (n - 4_101_000)


def sample(bounds: UtmBounds, terrain: Terrain) -> tuple[npt.NDArray[np.float32], NodeGrid]:
    grid = zone_grid(bounds)
    rows, cols = np.mgrid[0 : grid.height, 0 : grid.width]
    eastings = grid.west + cols * grid.cell
    northings = grid.north - rows * grid.cell
    return np.asarray(terrain(eastings, northings), dtype=np.float32), grid


def surface_errors(
    mesh: TerrainMesh, elevations: npt.NDArray[np.float32], grid: NodeGrid
) -> npt.NDArray[np.float64]:
    """Errore verticale in ogni nodo interno alla zona (NaN = nodo non coperto da triangoli).

    Calcolo indipendente da scipy: per ogni triangolo, coordinate baricentriche dei nodi
    nel suo riquadro, scritte per esteso.
    """
    inner = elevations[1:-1, 1:-1].astype(np.float64)
    rows, cols = np.mgrid[0 : inner.shape[0], 0 : inner.shape[1]]
    xs = grid.west + (cols + 1) * grid.cell - ORIGIN.easting
    zs = -(grid.north - (rows + 1) * grid.cell - ORIGIN.northing)
    ys = inner - ORIGIN.elevation
    errors = np.full(inner.shape, np.nan)
    positions = mesh.positions.astype(np.float64)
    for triangle in mesh.triangles[: mesh.surface_triangles]:
        (ax, ay, az), (bx, by, bz), (cx, cy, cz) = positions[triangle]
        near = (
            (xs >= min(ax, bx, cx) - 1e-3)
            & (xs <= max(ax, bx, cx) + 1e-3)
            & (zs >= min(az, bz, cz) - 1e-3)
            & (zs <= max(az, bz, cz) + 1e-3)
        )
        px, pz = xs[near] - ax, zs[near] - az
        det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
        wb = (px * (cz - az) - (cx - ax) * pz) / det
        wc = ((bx - ax) * pz - px * (bz - az)) / det
        wa = 1 - wb - wc
        inside = (wa >= -1e-9) & (wb >= -1e-9) & (wc >= -1e-9)
        error = np.abs(wa * ay + wb * by + wc * cy - ys[near])
        current = errors[near]
        current[inside] = np.fmax(current[inside], error[inside])
        errors[near] = current
    return errors


def face_normals(mesh: TerrainMesh, triangles: npt.NDArray[np.uint32]) -> npt.NDArray[np.float64]:
    p = mesh.positions.astype(np.float64)
    a, b, c = (p[triangles[:, i]] for i in range(3))
    cross = np.cross(b - a, c - a)
    return np.asarray(cross / np.linalg.norm(cross, axis=1, keepdims=True), dtype=np.float64)


def border_edges(triangles: npt.NDArray[np.uint32]) -> set[tuple[int, int]]:
    edges = {(int(t[i]), int(t[(i + 1) % 3])) for t in triangles for i in range(3)}
    return {(a, b) for a, b in edges if (b, a) not in edges}


POPOLO = WORLD.zone("piazza-del-popolo").bounds


@pytest.mark.parametrize("max_error", [0.1, 0.25, 0.5, 2.0])
def test_the_vertical_error_never_exceeds_the_threshold(max_error: float) -> None:
    elevations, grid = sample(POPOLO, hills)
    mesh = build_terrain_mesh(elevations, grid, ORIGIN, max_error=max_error)
    errors = surface_errors(mesh, elevations, grid)
    assert not np.isnan(errors).any(), "every grid node must be covered by a triangle"
    assert errors.max() <= max_error + 1e-4  # float32 delle posizioni
    assert mesh.max_error == pytest.approx(errors.max(), abs=1e-4)


def test_the_tin_uses_fewer_triangles_than_the_regular_grid() -> None:
    elevations, grid = sample(POPOLO, hills)
    mesh = build_terrain_mesh(elevations, grid, ORIGIN, max_error=0.5)
    regular = 2 * (grid.width - 3) * (grid.height - 3)
    assert mesh.surface_triangles < regular / 2


def test_the_triangles_tile_the_zone_without_gaps_or_overlaps() -> None:
    elevations, grid = sample(POPOLO, hills)
    mesh = build_terrain_mesh(elevations, grid, ORIGIN)
    normals = face_normals(mesh, mesh.triangles[: mesh.surface_triangles])
    p = mesh.positions.astype(np.float64)
    t = mesh.triangles[: mesh.surface_triangles]
    a, b, c = (p[t[:, i]] for i in range(3))
    # Area della proiezione sul piano orizzontale: la somma deve essere il rettangolo esatto.
    areas = np.cross(b - a, c - a)[:, 1] / 2
    width = POPOLO.max_easting - POPOLO.min_easting
    assert areas.sum() == pytest.approx(width * (POPOLO.max_northing - POPOLO.min_northing))
    assert (normals[:, 1] > 0).all(), "surface triangles must face up (counter-clockwise)"


def test_a_plane_needs_only_the_border_nodes_and_gets_its_exact_normal() -> None:
    elevations, grid = sample(POPOLO, plane)
    mesh = build_terrain_mesh(elevations, grid, ORIGIN)
    inner_w, inner_h = grid.width - 2, grid.height - 2
    assert mesh.surface_vertices == 2 * (inner_w + inner_h) - 4
    expected = np.array([-0.1, 1.0, -0.05]) / np.linalg.norm([-0.1, 1.0, -0.05])
    np.testing.assert_allclose(
        mesh.normals, np.broadcast_to(expected, mesh.normals.shape), atol=1e-4
    )


def test_vertices_are_in_scene_coordinates() -> None:
    elevations, grid = sample(POPOLO, plane)
    mesh = build_terrain_mesh(elevations, grid, ORIGIN)
    # Angolo Nord-Ovest della zona: Est minimo, Nord massimo → x negativa, z negativa.
    x = POPOLO.min_easting - ORIGIN.easting
    z = -(POPOLO.max_northing - ORIGIN.northing)
    height = float(np.asarray(plane(np.array(POPOLO.min_easting), np.array(POPOLO.max_northing))))
    corner = np.flatnonzero((mesh.positions[:, 0] == x) & (mesh.positions[:, 2] == z))
    assert len(corner) == 2  # il vertice di superficie e il suo gemello della gonna
    assert mesh.positions[corner[0], 1] == pytest.approx(height - ORIGIN.elevation, abs=1e-4)


def test_skirts_hang_from_every_border_edge_and_face_outwards() -> None:
    elevations, grid = sample(POPOLO, hills)
    mesh = build_terrain_mesh(elevations, grid, ORIGIN, skirt_depth=3.0)
    surface = mesh.triangles[: mesh.surface_triangles]
    skirts = mesh.triangles[mesh.surface_triangles :]
    top_border = border_edges(surface)
    assert len(skirts) == 2 * len(top_border)

    # Ogni vertice della gonna è un vertice di bordo abbassato di 3 m, con la stessa normale.
    skirt_vertices = mesh.positions[mesh.surface_vertices :]
    border_vertices = sorted({v for edge in top_border for v in edge})
    np.testing.assert_allclose(
        skirt_vertices[:, [0, 2]], mesh.positions[border_vertices][:, [0, 2]]
    )
    np.testing.assert_allclose(
        skirt_vertices[:, 1], mesh.positions[border_vertices, 1] - 3.0, atol=1e-4
    )
    np.testing.assert_array_equal(
        mesh.normals[mesh.surface_vertices :], mesh.normals[border_vertices]
    )

    # Le facce delle gonne sono verticali e guardano fuori dalla zona.
    normals = face_normals(mesh, skirts)
    centre = mesh.positions[: mesh.surface_vertices].mean(axis=0)
    outward = mesh.positions[skirts].mean(axis=1) - centre
    assert np.abs(normals[:, 1]).max() < 1e-6
    assert ((normals[:, [0, 2]] * outward[:, [0, 2]]).sum(axis=1) > 0).all()

    # Superficie + gonne restano aperte solo sul bordo inferiore delle gonne.
    for a, b in border_edges(mesh.triangles):
        assert a >= mesh.surface_vertices and b >= mesh.surface_vertices


def test_adjacent_zones_share_border_vertices_edges_and_normals() -> None:
    corso = WORLD.zone("corso-vittorio-emanuele").bounds
    assert corso.max_easting == POPOLO.min_easting  # il lato in comune del mondo reale
    meshes = [build_terrain_mesh(*sample(bounds, hills), ORIGIN) for bounds in (POPOLO, corso)]
    shared_x = np.float32(POPOLO.min_easting - ORIGIN.easting)
    z_range = (
        -(min(POPOLO.max_northing, corso.max_northing) - ORIGIN.northing),
        -(max(POPOLO.min_northing, corso.min_northing) - ORIGIN.northing),
    )

    def shared_edges(mesh: TerrainMesh) -> set[tuple[bytes, bytes]]:
        """Spigoli di superficie sul lato comune, come coppie (non orientate) di vertici."""
        result = set()
        for a, b in border_edges(mesh.triangles[: mesh.surface_triangles]):
            pa, pb = mesh.positions[a], mesh.positions[b]
            on_line = pa[0] == shared_x and pb[0] == shared_x
            in_range = all(z_range[0] <= p[2] <= z_range[1] for p in (pa, pb))
            if on_line and in_range:
                key_a = pa.tobytes() + mesh.normals[a].tobytes()
                key_b = pb.tobytes() + mesh.normals[b].tobytes()
                result.add((min(key_a, key_b), max(key_a, key_b)))
        return result

    popolo_edges, corso_edges = (shared_edges(mesh) for mesh in meshes)
    assert len(popolo_edges) == round((z_range[1] - z_range[0]) / 10)  # uno spigolo ogni 10 m
    assert popolo_edges == corso_edges  # stessi byte: nessuna fessura, nessuna cucitura di luce


def test_the_same_input_gives_the_same_mesh() -> None:
    elevations, grid = sample(POPOLO, hills)
    first = build_terrain_mesh(elevations, grid, ORIGIN)
    second = build_terrain_mesh(elevations.copy(), grid, ORIGIN)
    for name in ("positions", "normals", "triangles"):
        assert getattr(first, name).tobytes() == getattr(second, name).tobytes()


@settings(max_examples=40, deadline=None)
@given(
    heights=arrays(
        np.float32,
        st.tuples(st.integers(4, 14), st.integers(4, 14)),
        elements=st.floats(600, 700, width=32),
    ),
    max_error=st.floats(0.05, 5.0),
)
def test_any_terrain_respects_the_threshold_and_is_fully_covered(
    heights: npt.NDArray[np.float32], max_error: float
) -> None:
    grid = NodeGrid(
        west=491_000.0,
        north=4_101_800.0,
        width=heights.shape[1],
        height=heights.shape[0],
        cell=10.0,
    )
    mesh = build_terrain_mesh(heights, grid, ORIGIN, max_error=max_error)
    errors = surface_errors(mesh, heights, grid)
    assert not np.isnan(errors).any()
    assert errors.max() <= max_error + 1e-3


@pytest.mark.parametrize(
    ("kwargs", "message"),
    [
        ({"max_error": 0.0}, "max_error must be positive"),
        ({"skirt_depth": -1.0}, "skirt_depth must be positive"),
        ({"margin_nodes": 0}, "needs a margin ring"),
    ],
)
def test_invalid_parameters_are_rejected(kwargs: dict[str, float], message: str) -> None:
    elevations, grid = sample(POPOLO, plane)
    with pytest.raises(MeshError, match=message):
        build_terrain_mesh(elevations, grid, ORIGIN, **kwargs)  # type: ignore[arg-type]


def test_a_grid_thinner_than_two_nodes_is_rejected() -> None:
    with pytest.raises(MeshError, match="at least 2x2 nodes"):
        adaptive_tin(np.zeros((1, 5), dtype=np.float32), 0.5)
