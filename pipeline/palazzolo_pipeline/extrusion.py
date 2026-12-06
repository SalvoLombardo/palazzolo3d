"""Estrusione degli edifici: dall'impronta al solido LoD1 posato sul terreno (M3.3).

**LoD1** (*Level of Detail 1*, convenzione CityGML) vuol dire "scatola con tetto piano":
l'impronta alzata fino all'altezza dell'edificio (glossario: "LoD1 ed estrusione",
ADR-0013). È il primo passo: tetti a falde in M5.

**Base e tetto.** Palazzolo è in pendio: sotto un edificio il terreno può salire di qualche
metro. Si campiona la quota del suolo (raster di lavoro della zona, bilineare) nei vertici
dell'impronta e nei nodi del raster che cadono dentro, poi:

- le pareti partono da `minimo - 1,5 m`: una **fondazione** invisibile, sotto il punto più
  basso. Così nessun edificio resta sospeso, nemmeno dove la mesh del terreno (che dal
  raster si scosta al massimo di 0,25 m, ADR-0010) passa un po' sotto il raster;
- il tetto sta a `minimo + altezza`, ma almeno 2,5 m sopra il punto **più alto** del suolo:
  su un pendio forte una casa bassa altrimenti sparirebbe dentro il terreno a monte.

**La mesh.** Tetto e fondo sono l'impronta triangolata con un Delaunay *vincolato* (GEOS):
i lati dell'impronta e dei cortili restano lati dei triangoli. Le pareti sono un rettangolo
(due triangoli) per lato. I vertici non si condividono tra facce diverse: ogni faccia ha la
sua normale, e gli spigoli restano netti (glossario: "Normali"). Il solido è **chiuso**:
ogni spigolo appartiene a esattamente due triangoli, con versi opposti (glossario: "Solido
chiuso").

Ogni vertice porta anche l'**indice dell'edificio** (M3.3.2): unite tutte le case di una
zona in una mesh sola, il motore potrà ancora sapere a quale edificio appartiene un punto
(selezione, evidenziazione).

Coordinate di scena come in ADR-0003: x = Est, y = quota - quota dell'origine, z = -Nord.
I triangoli sono in senso antiorario visti dall'esterno, come vuole glTF.
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import pairwise

import numpy as np
import numpy.typing as npt
import shapely
from scipy.ndimage import map_coordinates
from shapely.geometry import MultiPolygon, Polygon
from shapely.geometry.polygon import orient

from palazzolo_pipeline.buildings import Footprint
from palazzolo_pipeline.geo import SceneOrigin
from palazzolo_pipeline.terrain.raster import Elevations, NodeGrid

#: Profondità della fondazione sotto il punto più basso del suolo (m).
FOUNDATION_M = 1.5
#: Quanto il tetto sporge almeno sopra il punto più alto del suolo (m).
MIN_EXPOSED_M = 2.5


@dataclass(frozen=True, slots=True)
class BuildingLevels:
    """Quote assolute (m s.l.m.) di un edificio."""

    ground_min: float
    ground_max: float
    base: float
    top: float


class GroundSampler:
    """Quota del suolo in punti UTM qualsiasi, per interpolazione bilineare del raster."""

    def __init__(self, elevations: Elevations, grid: NodeGrid) -> None:
        self._elevations = elevations.astype(np.float64)
        self._grid = grid

    def at(self, points: npt.NDArray[np.float64]) -> npt.NDArray[np.float64]:
        """Quote nei punti (N, 2) di Est e Nord. Fuori dal raster vale il bordo più vicino."""
        grid = self._grid
        cols = (points[:, 0] - grid.west) / grid.cell
        rows = (grid.north - points[:, 1]) / grid.cell
        # `order=1` è l'interpolazione bilineare: la stessa usata per costruire il raster.
        sampled = map_coordinates(self._elevations, [rows, cols], order=1, mode="nearest")
        return np.asarray(sampled, dtype=np.float64)

    def nodes_inside(self, footprint: Footprint) -> npt.NDArray[np.float64]:
        """I nodi del raster che cadono dentro l'impronta, come punti (N, 2)."""
        grid = self._grid
        min_e, min_n, max_e, max_n = footprint.bounds
        first_col = max(int(np.ceil((min_e - grid.west) / grid.cell)), 0)
        last_col = min(int(np.floor((max_e - grid.west) / grid.cell)), grid.width - 1)
        first_row = max(int(np.ceil((grid.north - max_n) / grid.cell)), 0)
        last_row = min(int(np.floor((grid.north - min_n) / grid.cell)), grid.height - 1)
        if first_col > last_col or first_row > last_row:
            return np.empty((0, 2))
        cols, rows = np.meshgrid(
            np.arange(first_col, last_col + 1), np.arange(first_row, last_row + 1)
        )
        eastings = grid.west + cols.ravel() * grid.cell
        northings = grid.north - rows.ravel() * grid.cell
        inside = shapely.contains_xy(footprint, eastings, northings)
        return np.column_stack([eastings[inside], northings[inside]])


def footprint_vertices(footprint: Footprint) -> npt.NDArray[np.float64]:
    """Tutti i vertici dell'impronta (bordi e cortili), come punti (N, 2)."""
    return np.asarray(shapely.get_coordinates(footprint), dtype=np.float64)


def building_levels(footprint: Footprint, height: float, ground: GroundSampler) -> BuildingLevels:
    """Base e tetto dell'edificio (vedi docstring del modulo)."""
    samples = np.concatenate([footprint_vertices(footprint), ground.nodes_inside(footprint)])
    heights = ground.at(samples)
    ground_min, ground_max = float(heights.min()), float(heights.max())
    return BuildingLevels(
        ground_min=ground_min,
        ground_max=ground_max,
        base=ground_min - FOUNDATION_M,
        top=max(ground_min + height, ground_max + MIN_EXPOSED_M),
    )


@dataclass(frozen=True, slots=True)
class SolidMesh:
    """Triangoli di uno o più edifici, pronti per un GLB."""

    positions: npt.NDArray[np.float32]  # (n, 3) coordinate di scena
    normals: npt.NDArray[np.float32]  # (n, 3)
    triangles: npt.NDArray[np.uint32]  # (m, 3)
    building_ids: npt.NDArray[np.float32]  # (n,) indice dell'edificio di ogni vertice

    @staticmethod
    def concatenate(meshes: list[SolidMesh]) -> SolidMesh:
        """Unisce più mesh in una: gli indici dei triangoli si spostano dei vertici precedenti."""
        offsets = np.cumsum([0] + [len(mesh.positions) for mesh in meshes[:-1]])
        return SolidMesh(
            positions=np.concatenate([m.positions for m in meshes]).astype(np.float32),
            normals=np.concatenate([m.normals for m in meshes]).astype(np.float32),
            triangles=np.concatenate(
                [m.triangles + offset for m, offset in zip(meshes, offsets, strict=True)]
            ).astype(np.uint32),
            building_ids=np.concatenate([m.building_ids for m in meshes]).astype(np.float32),
        )


class _Builder:
    """Accumula facce: ogni faccia ha i suoi vertici, con la sua normale."""

    def __init__(self, origin: SceneOrigin) -> None:
        self._origin = origin
        self.positions: list[tuple[float, float, float]] = []
        self.normals: list[tuple[float, float, float]] = []
        self.triangles: list[tuple[int, int, int]] = []

    def scene(
        self, easting: float, northing: float, elevation: float
    ) -> tuple[float, float, float]:
        o = self._origin
        return (easting - o.easting, elevation - o.elevation, -(northing - o.northing))

    def face(
        self,
        corners: list[tuple[float, float, float]],
        normal: tuple[float, float, float],
        triangles: list[tuple[int, int, int]],
    ) -> None:
        start = len(self.positions)
        self.positions.extend(corners)
        self.normals.extend([normal] * len(corners))
        self.triangles.extend((start + a, start + b, start + c) for a, b, c in triangles)


def _cap_triangles(polygon: Polygon) -> list[list[tuple[float, float]]]:
    """Triangoli dell'impronta (Delaunay vincolato), ciascuno in senso antiorario sulla mappa."""
    triangles = shapely.constrained_delaunay_triangles(polygon)
    return [
        [(float(x), float(y)) for x, y in orient(triangle, sign=1.0).exterior.coords[:3]]
        for triangle in triangles.geoms
        if isinstance(triangle, Polygon) and triangle.area > 0
    ]


def extrude(
    footprint: Footprint, levels: BuildingLevels, origin: SceneOrigin, building_index: int
) -> SolidMesh:
    """Il solido chiuso dell'edificio, in coordinate di scena."""
    builder = _Builder(origin)
    polygons = list(footprint.geoms) if isinstance(footprint, MultiPolygon) else [footprint]
    for polygon in polygons:
        polygon = orient(polygon, sign=1.0)  # bordo antiorario, cortili orari
        for triangle in _cap_triangles(polygon):
            # Tetto: guarda in alto, triangoli antiorari visti dall'alto come sulla mappa.
            roof = [builder.scene(e, n, levels.top) for e, n in triangle]
            builder.face(roof, (0.0, 1.0, 0.0), [(0, 1, 2)])
            # Fondo: guarda in basso, quindi verso invertito.
            floor = [builder.scene(e, n, levels.base) for e, n in triangle]
            builder.face(floor, (0.0, -1.0, 0.0), [(0, 2, 1)])
        for ring in (polygon.exterior, *polygon.interiors):
            coords = list(ring.coords)
            for (e1, n1), (e2, n2) in pairwise(coords):
                # Con il bordo antiorario e i cortili orari, l'esterno del solido sta sempre a
                # destra del verso di percorrenza: la normale è il lato ruotato di 90° a destra.
                de, dn = e2 - e1, n2 - n1
                length = float(np.hypot(de, dn))
                normal = (dn / length, 0.0, de / length)  # (Est, su, Sud) = (dn, 0, -(-de))
                corners = [
                    builder.scene(e1, n1, levels.base),
                    builder.scene(e2, n2, levels.base),
                    builder.scene(e2, n2, levels.top),
                    builder.scene(e1, n1, levels.top),
                ]
                builder.face(corners, normal, [(0, 1, 2), (0, 2, 3)])
    count = len(builder.positions)
    return SolidMesh(
        positions=np.asarray(builder.positions, dtype=np.float32),
        normals=np.asarray(builder.normals, dtype=np.float32),
        triangles=np.asarray(builder.triangles, dtype=np.uint32).reshape(-1, 3),
        building_ids=np.full(count, building_index, dtype=np.float32),
    )
