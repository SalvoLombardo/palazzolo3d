"""Il layer degli edifici di una zona: dalle impronte pubblicate al GLB (M3.3).

**Da dove si parte.** Dal GeoJSON ODbL di `extract-osm` (`output/odbl/buildings.geojson`):
impronte già ripulite e altezze con la fonte (M3.2). Così ciò che si pubblica sotto ODbL
è esattamente ciò che va in scena.

**Quali edifici in quale zona.** Un edificio appartiene alla zona che contiene il suo
baricentro: ogni edificio finisce in una sola zona, anche se sporge oltre il confine (le
gonne del terreno e la fondazione nascondono il bordo).

**Il GLB.** Una sola mesh per zona con tutti gli edifici, un solo materiale (pietra chiara):
una draw call per zona (glossario: "Draw call", "Merge e BatchedMesh"). Le posizioni sono
quantizzate al centimetro e le normali a 8 bit (M3.4, ADR-0014, glossario: "Quantizzazione"):
il GLB è pronto per la compressione meshopt del comando `build` (`compression.py`). Ogni vertice ha
l'attributo `_BUILDING_ID` (M3.3.2), l'indice dell'edificio nell'elenco `buildingIds`
delle `extras` della mesh, che contiene gli id OSM (`way/123`): il motore potrà risalire
dall'oggetto colpito all'edificio, per selezionarlo o evidenziarlo.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
from shapely.geometry import MultiPolygon, Polygon, shape

from palazzolo_pipeline import __version__
from palazzolo_pipeline.buildings import Footprint, to_utm
from palazzolo_pipeline.extrusion import GroundSampler, SolidMesh, building_levels, extrude
from palazzolo_pipeline.geo import SceneOrigin
from palazzolo_pipeline.gltf import GltfMesh, PbrMaterial, encode_glb, quantize_positions
from palazzolo_pipeline.terrain.build import srgb_to_linear
from palazzolo_pipeline.terrain.raster import read_raster
from palazzolo_pipeline.world import UtmBounds

#: Pietra calcarea chiara (sRGB #D6CBB3), il materiale tipico del centro storico. Un solo
#: materiale per tutti: materiali per tipo di edificio solo se la revisione visiva della scena
#: (M3.6) li chiederà, perché ognuno costa una draw call in più per zona (ADR-0014).
BUILDING_MATERIAL = PbrMaterial(
    name="buildings",
    base_color=(srgb_to_linear(0xD6), srgb_to_linear(0xCB), srgb_to_linear(0xB3), 1.0),
    metallic=0.0,
    roughness=0.9,
)
#: Nome dell'attributo per vertice con l'indice dell'edificio (glTF vuole il `_` iniziale).
BUILDING_ID_ATTRIBUTE = "_BUILDING_ID"
#: Passo della quantizzazione delle posizioni (m): mezzo centimetro di errore al massimo, ben
#: sotto la precisione delle impronte OSM; con uint16 basta per zone fino a 655 m.
BUILDING_QUANTIZATION_M = 0.01


class BuildingLayerError(ValueError):
    """GeoJSON degli edifici illeggibile o incoerente."""


@dataclass(frozen=True, slots=True)
class ZoneBuildings:
    """Il layer degli edifici di una zona, pronto per la compressione e il manifest."""

    data: bytes  # GLB quantizzato, non ancora compresso
    triangles: int
    #: Le posizioni che la GPU ricostruirà dagli interi: la scatola della zona le contiene.
    positions: npt.NDArray[np.float64]


@dataclass(frozen=True, slots=True)
class BuildingFootprint:
    osm_id: str
    footprint: Footprint  # metri UTM 33N
    height: float


def load_footprints(path: Path) -> list[BuildingFootprint]:
    """Legge il GeoJSON degli edifici e porta le impronte in metri, nell'ordine del file."""
    try:
        document: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise BuildingLayerError(f"cannot read {path.name}: {error}") from error
    footprints: list[BuildingFootprint] = []
    for feature in document.get("features", []):
        properties = feature.get("properties", {})
        osm_id, height = properties.get("osm_id"), properties.get("height_m")
        geometry = shape(feature.get("geometry"))
        if not isinstance(osm_id, str) or not isinstance(height, int | float) or height <= 0:
            raise BuildingLayerError(f"feature {feature.get('id')!r} lacks osm_id or height_m")
        footprint = to_utm(geometry)
        if not isinstance(footprint, Polygon | MultiPolygon) or not footprint.is_valid:
            raise BuildingLayerError(f"{osm_id}: footprint is not a valid polygon")
        footprints.append(BuildingFootprint(osm_id, footprint, float(height)))
    return footprints


def zone_footprints(
    footprints: list[BuildingFootprint], bounds: UtmBounds
) -> list[BuildingFootprint]:
    """Gli edifici con il baricentro dentro la zona.

    Il rettangolo è semiaperto, [min, max): zone adiacenti condividono un lato (la piazza
    inizia dove finisce il Corso), e un baricentro proprio sul lato comune va in una zona
    sola, quella a est o a nord.
    """

    def inside(building: BuildingFootprint) -> bool:
        centre = building.footprint.centroid
        return (
            bounds.min_easting <= centre.x < bounds.max_easting
            and bounds.min_northing <= centre.y < bounds.max_northing
        )

    return [building for building in footprints if inside(building)]


def build_zone_buildings(
    buildings: list[BuildingFootprint], raster: Path, zone_id: str, origin: SceneOrigin
) -> ZoneBuildings | None:
    """GLB degli edifici della zona, o `None` se la zona non ne ha."""
    if not buildings:
        return None
    elevations, grid = read_raster(raster)
    ground = GroundSampler(elevations, grid)
    solids = [
        extrude(b.footprint, building_levels(b.footprint, b.height, ground), origin, index)
        for index, b in enumerate(buildings)
    ]
    mesh = SolidMesh.concatenate(solids)
    data = encode_glb(
        GltfMesh(
            name=f"buildings-{zone_id}",
            positions=mesh.positions,
            normals=mesh.normals,
            triangles=mesh.triangles,
            material=BUILDING_MATERIAL,
            extras={"buildingIds": [b.osm_id for b in buildings]},
            custom_attributes={BUILDING_ID_ATTRIBUTE: mesh.building_ids.astype(np.float32)},
            quantization_step=BUILDING_QUANTIZATION_M,
        ),
        generator=f"palazzolo-pipeline {__version__}",
    )
    seen = quantize_positions(mesh.positions, BUILDING_QUANTIZATION_M).dequantized()
    return ZoneBuildings(data=data, triangles=len(mesh.triangles), positions=seen)
