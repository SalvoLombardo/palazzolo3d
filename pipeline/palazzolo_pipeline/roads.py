"""Strade da OSM: nastri per tipo di strada drappeggiati sul terreno (M3.5, ADR-0015).

**Da dove si parte.** Dal GeoJSON ODbL di `extract-osm` (`output/odbl/roads.geojson`): una
linea per strada, con i tag OSM. Ogni tipo (`highway=*`) ha una larghezza tipica e appartiene
a un **genere** di superficie (carreggiata, area pedonale, sentiero) con il suo colore.

**Nastri.** La linea si "gonfia" della metà della larghezza da ogni lato (un *buffer*, con
estremità e curve arrotondate: gli incroci si saldano senza fessure). I nastri dello stesso
genere si uniscono, e da ogni genere si toglie lo spazio dei generi più importanti: alla
fine **nessuna superficie si sovrappone a un'altra**. Due superfici sovrapposte alla stessa
quota darebbero z-fighting: la GPU non saprebbe quale disegnare davanti, e lo sfarfallio
cambierebbe a ogni movimento della camera (glossario: "Depth buffer e z-fighting").

**Drappeggio esatto sul terreno.** Non si campiona il raster (la mesh del terreno se ne
scosta fino a 0,25 m, ADR-0010) ma la **mesh del terreno stessa**: i nastri si ritagliano
sui suoi triangoli, e ogni pezzo sta nel piano del triangolo sotto di lui, alzato di
`ROAD_LIFT_M`. Strada e terreno sono quindi paralleli ovunque, a distanza costante: non si
incrociano mai, nemmeno sui crinali. I vertici sui lati comuni a due triangoli (o a due
zone, che condividono i nodi di bordo) hanno la stessa quota da entrambe le parti.

**Il GLB.** Una mesh per zona con un solo materiale: il colore del genere è un attributo per
vertice (`COLOR_0`), quindi tutte le strade di una zona sono una draw call. Le normali sono
quelle del terreno nello stesso punto: strada e terreno ricevono la stessa luce. Posizioni
al centimetro e compressione meshopt come per gli edifici (ADR-0014).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import shapely
from shapely.geometry import LineString, Polygon, box, shape
from shapely.geometry.base import BaseGeometry
from shapely.geometry.polygon import orient

from palazzolo_pipeline import __version__
from palazzolo_pipeline.buildings import parse_positive_number, to_utm
from palazzolo_pipeline.geo import SceneOrigin
from palazzolo_pipeline.gltf import GltfMesh, PbrMaterial, encode_glb, quantize_positions
from palazzolo_pipeline.layers import ZoneLayer
from palazzolo_pipeline.terrain.build import srgb_to_linear
from palazzolo_pipeline.terrain.mesh import TerrainMesh
from palazzolo_pipeline.world import UtmBounds

#: Quanto le strade stanno sopra il terreno (m). Con il piano near a 0,5 m e un depth buffer
#: a 24 bit, la quota minima distinguibile a 1 km dalla camera è circa 0,12 m (d² / (near ·
#: 2²⁴)): 0,2 m restano separati fino alle inquadrature più lontane. Il motore aggiungerà
#: il polygon offset del materiale (M3.6) come seconda difesa.
ROAD_LIFT_M = 0.2
#: Passo della quantizzazione delle posizioni (m), come per gli edifici.
ROAD_QUANTIZATION_M = 0.01
#: Un `width` OSM fuori da qui è quasi certamente un errore di battitura.
MIN_WIDTH_M, MAX_WIDTH_M = 0.5, 30.0
#: Pezzi più piccoli di 1 cm² sono residui numerici del ritaglio, non superfici.
MIN_PIECE_AREA_M2 = 1e-4
#: Segmenti per quarto di cerchio nelle curve e nelle estremità arrotondate.
QUAD_SEGMENTS = 4


@dataclass(frozen=True, slots=True)
class RoadKind:
    """Un genere di superficie stradale: nome, colore sRGB e tipi OSM con la larghezza (m)."""

    name: str
    color_srgb: tuple[int, int, int]
    widths_m: dict[str, float]


#: In ordine di priorità: dove due generi si sovrappongono vince il primo.
ROAD_KINDS: tuple[RoadKind, ...] = (
    # Basolato scuro delle vie carrabili; larghezze del centro storico, strade strette.
    RoadKind(
        "carriageway",
        (0x6B, 0x65, 0x60),
        {
            "secondary": 7.0,
            "tertiary": 6.0,
            "unclassified": 5.0,
            "residential": 5.0,
            "living_street": 4.5,
            "service": 3.5,
        },
    ),
    # Lastricato chiaro di vie pedonali, marciapiedi e scalinate.
    RoadKind(
        "pedestrian",
        (0xB3, 0xA8, 0x94),
        {"pedestrian": 5.0, "footway": 2.0, "cycleway": 2.0, "steps": 2.5},
    ),
    # Terra battuta.
    RoadKind("path", (0x9C, 0x8A, 0x6E), {"path": 1.5, "track": 3.0}),
)

ROAD_MATERIAL = PbrMaterial(name="roads", base_color=(1.0, 1.0, 1.0, 1.0), roughness=0.95)


class RoadLayerError(ValueError):
    """GeoJSON delle strade illeggibile o incoerente."""


@dataclass(frozen=True, slots=True)
class Road:
    osm_id: str
    kind: str
    width: float
    geometry: BaseGeometry  # linea (o area pedonale) in metri UTM 33N


def road_style(tags: dict[str, str]) -> tuple[str, float] | None:
    """Genere e larghezza di una strada, o `None` se non va disegnata sul terreno.

    Gallerie e ponti restano fuori: drappeggiati sul terreno mentirebbero (un ponte finirebbe
    in fondo alla valle). Un `width` plausibile vince sulla larghezza tipica del tipo.
    """
    if tags.get("tunnel") in {"yes", "culvert"} or tags.get("bridge", "no") != "no":
        return None
    highway = tags.get("highway", "")
    for kind in ROAD_KINDS:
        if highway in kind.widths_m:
            width = parse_positive_number(tags.get("width"))
            if width is None or not MIN_WIDTH_M <= width <= MAX_WIDTH_M:
                width = kind.widths_m[highway]
            return kind.name, width
    return None


def load_roads(path: Path) -> list[Road]:
    """Le strade da disegnare, in metri, nell'ordine del file."""
    try:
        document: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RoadLayerError(f"cannot read {path.name}: {error}") from error
    roads: list[Road] = []
    for feature in document.get("features", []):
        properties = feature.get("properties", {})
        osm_id, tags = properties.get("osm_id"), properties.get("tags")
        if not isinstance(osm_id, str) or not isinstance(tags, dict):
            raise RoadLayerError(f"feature {feature.get('id')!r} lacks osm_id or tags")
        style = road_style(tags)
        if style is None:
            continue
        geometry = to_utm(shape(feature.get("geometry")))
        # Un'area pedonale (`area=yes` su una linea chiusa) è già una superficie.
        if (
            tags.get("area") == "yes"
            and isinstance(geometry, LineString)
            and geometry.is_ring
            and len(geometry.coords) >= 4
        ):
            geometry = Polygon(geometry.coords)
        roads.append(Road(osm_id, style[0], style[1], geometry))
    return roads


def road_surfaces(roads: list[Road]) -> dict[str, BaseGeometry]:
    """Le superfici di ogni genere, senza sovrapposizioni (vedi docstring del modulo)."""
    taken: BaseGeometry = Polygon()
    surfaces: dict[str, BaseGeometry] = {}
    for kind in ROAD_KINDS:
        ribbons = [
            road.geometry
            if isinstance(road.geometry, Polygon)
            else road.geometry.buffer(road.width / 2, quad_segs=QUAD_SEGMENTS)
            for road in roads
            if road.kind == kind.name
        ]
        if not ribbons:
            continue
        surface = shapely.union_all(ribbons).difference(taken)
        if not surface.is_empty:
            surfaces[kind.name] = surface
            taken = taken.union(surface)
    return surfaces


@dataclass(frozen=True, slots=True)
class RoadMesh:
    positions: npt.NDArray[np.float32]  # (n, 3) coordinate di scena
    normals: npt.NDArray[np.float32]  # (n, 3)
    colors: npt.NDArray[np.float32]  # (n, 3) RGB lineare
    triangles: npt.NDArray[np.uint32]  # (m, 3)


def _polygons(geometry: BaseGeometry) -> list[Polygon]:
    if isinstance(geometry, Polygon):
        return [geometry] if geometry.area >= MIN_PIECE_AREA_M2 else []
    return [polygon for part in getattr(geometry, "geoms", ()) for polygon in _polygons(part)]


def drape(
    surfaces: dict[str, BaseGeometry], terrain: TerrainMesh, origin: SceneOrigin
) -> RoadMesh | None:
    """Le superfici ritagliate sui triangoli del terreno e posate su di essi (vedi docstring)."""
    colors = {
        kind.name: tuple(srgb_to_linear(channel) for channel in kind.color_srgb)
        for kind in ROAD_KINDS
    }
    # Indice spaziale dei pezzi di superficie: ogni triangolo del terreno interroga solo i
    # pezzi che lo toccano, invece di tutti (come un indice su una tabella).
    parts = [(name, part) for name, surface in surfaces.items() for part in _polygons(surface)]
    if not parts:
        return None
    tree = shapely.STRtree([part for _, part in parts])

    corners = terrain.positions.astype(np.float64)
    eastings = corners[:, 0] + origin.easting
    northings = origin.northing - corners[:, 2]
    elevations = corners[:, 1] + origin.elevation

    positions: list[npt.NDArray[np.float64]] = []
    normals: list[npt.NDArray[np.float64]] = []
    vertex_colors: list[npt.NDArray[np.float64]] = []
    for a, b, c in terrain.triangles[: terrain.surface_triangles]:
        ids = [int(a), int(b), int(c)]
        ground = Polygon(zip(eastings[ids], northings[ids], strict=True))
        if ground.area <= 0:
            continue
        for index in tree.query(ground, predicate="intersects"):
            name, part = parts[int(index)]
            for piece in _polygons(ground.intersection(part)):
                # Delaunay vincolato (GEOS): i lati del pezzo restano lati dei triangoli.
                for triangle in shapely.constrained_delaunay_triangles(piece).geoms:
                    if not isinstance(triangle, Polygon) or triangle.area < MIN_PIECE_AREA_M2:
                        continue
                    points = np.asarray(orient(triangle, sign=1.0).exterior.coords[:3])
                    weights = _barycentric(points, eastings[ids], northings[ids])
                    # Nel piano del triangolo del terreno (pesi baricentrici), più il distacco.
                    height = weights @ elevations[ids] + ROAD_LIFT_M
                    normal = weights @ terrain.normals[ids].astype(np.float64)
                    normal /= np.linalg.norm(normal, axis=1, keepdims=True)
                    positions.append(
                        np.column_stack(
                            [
                                points[:, 0] - origin.easting,
                                height - origin.elevation,
                                origin.northing - points[:, 1],
                            ]
                        )
                    )
                    normals.append(normal)
                    vertex_colors.append(np.tile(colors[name], (3, 1)))
    if not positions:
        return None
    count = len(positions) * 3
    return RoadMesh(
        positions=np.concatenate(positions).astype(np.float32),
        normals=np.concatenate(normals).astype(np.float32),
        colors=np.concatenate(vertex_colors).astype(np.float32),
        # Ogni triangolo ha i suoi tre vertici, in senso antiorario visto dall'alto.
        triangles=np.arange(count, dtype=np.uint32).reshape(-1, 3),
    )


def _barycentric(
    points: npt.NDArray[np.float64],
    eastings: npt.NDArray[np.float64],
    northings: npt.NDArray[np.float64],
) -> npt.NDArray[np.float64]:
    """Pesi (n, 3) dei punti rispetto ai tre vertici: sommano a 1 e danno il punto."""
    matrix = np.vstack([eastings, northings, np.ones(3)])
    rhs = np.vstack([points[:, 0], points[:, 1], np.ones(len(points))])
    return np.linalg.solve(matrix, rhs).T


def zone_roads(roads: list[Road], bounds: UtmBounds) -> list[Road]:
    """Le strade che possono toccare la zona: il ritaglio sul terreno farà il resto."""
    margin = max((road.width for road in roads), default=0.0)
    area = box(
        bounds.min_easting - margin,
        bounds.min_northing - margin,
        bounds.max_easting + margin,
        bounds.max_northing + margin,
    )
    return [road for road in roads if road.geometry.intersects(area)]


def build_zone_roads(
    roads: list[Road], terrain: TerrainMesh, zone_id: str, origin: SceneOrigin
) -> ZoneLayer | None:
    """GLB delle strade della zona, o `None` se la zona non ne ha."""
    mesh = drape(road_surfaces(roads), terrain, origin)
    if mesh is None:
        return None
    data = encode_glb(
        GltfMesh(
            name=f"roads-{zone_id}",
            positions=mesh.positions,
            normals=mesh.normals,
            triangles=mesh.triangles,
            material=ROAD_MATERIAL,
            colors=mesh.colors,
            quantization_step=ROAD_QUANTIZATION_M,
        ),
        generator=f"palazzolo-pipeline {__version__}",
    )
    seen = quantize_positions(mesh.positions, ROAD_QUANTIZATION_M).dequantized()
    return ZoneLayer(data=data, triangles=len(mesh.triangles), positions=seen)
