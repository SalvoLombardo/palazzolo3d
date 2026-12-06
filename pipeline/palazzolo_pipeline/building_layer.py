"""Il layer degli edifici di una zona: dalle impronte pubblicate al GLB (M3.3).

**Da dove si parte.** Dal GeoJSON ODbL di `extract-osm` (`output/odbl/buildings.geojson`):
impronte già ripulite e altezze con la fonte (M3.2). Così ciò che si pubblica sotto ODbL
è esattamente ciò che va in scena.

**Quali edifici in quale zona.** Un edificio appartiene alla zona che contiene il suo
baricentro: ogni edificio finisce in una sola zona, anche se sporge oltre il confine (le
gonne del terreno e la fondazione nascondono il bordo).

**Il GLB.** Una sola mesh per zona con tutti gli edifici, un solo materiale (pietra chiara):
una draw call per zona (glossario: "Draw call", "Merge e BatchedMesh"). Ogni vertice ha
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
from shapely.geometry import MultiPolygon, Polygon, shape

from palazzolo_pipeline import __version__
from palazzolo_pipeline.buildings import Footprint, to_utm
from palazzolo_pipeline.extrusion import GroundSampler, SolidMesh, building_levels, extrude
from palazzolo_pipeline.geo import SceneOrigin
from palazzolo_pipeline.gltf import GltfMesh, PbrMaterial, encode_glb
from palazzolo_pipeline.terrain.build import srgb_to_linear
from palazzolo_pipeline.terrain.raster import read_raster
from palazzolo_pipeline.world import UtmBounds

#: Pietra calcarea chiara (sRGB #D6CBB3), il materiale tipico del centro storico. Un colore
#: neutro finché i materiali per tipo di edificio non arriveranno (M3.4).
BUILDING_MATERIAL = PbrMaterial(
    name="buildings",
    base_color=(srgb_to_linear(0xD6), srgb_to_linear(0xCB), srgb_to_linear(0xB3), 1.0),
    metallic=0.0,
    roughness=0.9,
)
#: Nome dell'attributo per vertice con l'indice dell'edificio (glTF vuole il `_` iniziale).
BUILDING_ID_ATTRIBUTE = "_BUILDING_ID"


class BuildingLayerError(ValueError):
    """GeoJSON degli edifici illeggibile o incoerente."""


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
) -> tuple[SolidMesh, bytes] | None:
    """Mesh e GLB degli edifici della zona, o `None` se la zona non ne ha."""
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
        ),
        generator=f"palazzolo-pipeline {__version__}",
    )
    return mesh, data
