"""Edifici da OSM: impronte valide e altezze con la loro fonte (M3.2, docs/data-pipeline.md).

**Impronte (M3.2.1).** In OSM un edificio è un anello di nodi disegnato a mano, e capita
che non sia un poligono valido: lati che si incrociano (un "papillon"), nodi ripetuti,
punte di pochi centimetri. Estrudere un poligono invalido darebbe pareti che si
compenetrano e normali sbagliate. Ogni impronta passa quindi da:

1. conversione in metri (UTM 33N): tolleranze e aree hanno senso solo in metri;
2. rimozione dei nodi ripetuti;
3. riparazione con `make_valid` di GEOS (metodo `structure`: tratta gli anelli come bordi di
   aree, quindi un papillon diventa due triangoli e un cortile resta un buco);
4. semplificazione a 10 cm, che conserva la topologia: toglie nodi allineati e micro-punte,
   ben sotto la precisione del DEM (10 m) e di un disegno su ortofoto;
5. scarto delle parti e dei cortili sotto i 2 m²: sono residui della riparazione, non stanze;
6. orientamento: bordo esterno in senso antiorario, cortili in senso orario.

**Altezze (M3.2.2).** In ordine di priorità: il tag `height` (metri misurati o stimati da chi
mappa), poi `building:levels` (+ `roof:levels`) per 3,3 m, poi un valore tipico per il tipo
di edificio. Ogni edificio porta con sé la **fonte** dell'altezza usata: chi guarda la scena
(o lo studio) deve poter distinguere un'altezza vera da una stima.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

import numpy as np
import numpy.typing as npt
import shapely
from shapely.geometry import MultiPolygon, Polygon
from shapely.geometry.base import BaseGeometry
from shapely.geometry.polygon import orient

from palazzolo_pipeline.geo import UTM_33N, WGS84, transform_coords

#: Tolleranza della semplificazione (m): sotto la precisione del DEM e dei disegni OSM.
SIMPLIFY_TOLERANCE_M = 0.1
#: Area minima (m²) di una parte o di un cortile: sotto è un residuo della riparazione.
MIN_AREA_M2 = 2.0

#: Altezza di un piano (m): 3,3 m tiene conto dei soffitti alti del centro storico.
LEVEL_HEIGHT_M = 3.3
#: Piani di un edificio senza altre informazioni: il centro storico è fatto di case basse.
DEFAULT_LEVELS = 2
#: Limiti di plausibilità: fuori da qui un tag è quasi certamente un errore di battitura.
MAX_HEIGHT_M = 80.0
MAX_LEVELS = 25
#: Altezze tipiche per tipo di edificio (valore di `building=*`), quando OSM non dice altro.
DEFAULT_HEIGHTS_M: dict[str, float] = {
    "basilica": 20.0,
    "cathedral": 20.0,
    "church": 15.0,
    "chapel": 8.0,
    "garage": 3.0,
    "garages": 3.0,
    "greenhouse": 3.0,
    "hut": 3.0,
    "kiosk": 3.0,
    "roof": 4.0,
    "ruins": 4.0,
    "shed": 2.5,
}

_NUMBER = re.compile(r"^\s*(\d+(?:[.,]\d+)?)\s*(m)?\s*$")


@dataclass(frozen=True, slots=True)
class BuildingHeight:
    meters: float
    #: `height`, `building:levels`, `default:<tipo>` o `default`.
    source: str


def parse_positive_number(value: str | None) -> float | None:
    """Un numero positivo da un tag OSM: accetta `12`, `12.5`, `12,5` e `12 m`."""
    if value is None:
        return None
    match = _NUMBER.fullmatch(value)
    if match is None:
        return None
    number = float(match.group(1).replace(",", "."))
    return number if number > 0 else None


def building_height(tags: dict[str, str]) -> BuildingHeight:
    """Altezza dell'edificio e da dove viene (vedi docstring del modulo)."""
    height = parse_positive_number(tags.get("height"))
    if height is not None and height <= MAX_HEIGHT_M:
        return BuildingHeight(height, "height")

    levels = parse_positive_number(tags.get("building:levels"))
    if levels is not None and levels <= MAX_LEVELS:
        roof_levels = parse_positive_number(tags.get("roof:levels")) or 0.0
        if roof_levels <= MAX_LEVELS:
            return BuildingHeight(
                round((levels + roof_levels) * LEVEL_HEIGHT_M, 2), "building:levels"
            )

    kind = tags.get("building", "yes")
    if kind in DEFAULT_HEIGHTS_M:
        return BuildingHeight(DEFAULT_HEIGHTS_M[kind], f"default:{kind}")
    return BuildingHeight(round(DEFAULT_LEVELS * LEVEL_HEIGHT_M, 2), "default")


type Footprint = Polygon | MultiPolygon


def _project(geometry: BaseGeometry, source_crs: str, target_crs: str) -> BaseGeometry:
    def convert(coords: npt.NDArray[np.float64]) -> npt.NDArray[np.float64]:
        return transform_coords(source_crs, target_crs, coords)

    return shapely.transform(geometry, convert)


def to_utm(geometry: BaseGeometry) -> BaseGeometry:
    """Da longitudine/latitudine WGS84 a metri UTM 33N."""
    return _project(geometry, WGS84, UTM_33N)


def to_wgs84(geometry: BaseGeometry) -> BaseGeometry:
    """Da metri UTM 33N a longitudine/latitudine WGS84."""
    return _project(geometry, UTM_33N, WGS84)


def _polygons(geometry: BaseGeometry) -> list[Polygon]:
    """Le parti poligonali di una geometria qualunque: la riparazione può lasciare linee o
    punti (un lato ripassato due volte), che per un'impronta non significano nulla."""
    if isinstance(geometry, Polygon):
        return [geometry] if not geometry.is_empty else []
    if isinstance(geometry, MultiPolygon):
        return [part for part in geometry.geoms if not part.is_empty]
    parts = getattr(geometry, "geoms", ())
    return [polygon for part in parts for polygon in _polygons(part)]


def _without_small_holes(polygon: Polygon) -> Polygon:
    holes = [ring for ring in polygon.interiors if Polygon(ring).area >= MIN_AREA_M2]
    return Polygon(polygon.exterior, holes)


def clean_footprint(footprint: BaseGeometry) -> Footprint | None:
    """Impronta valida in metri (vedi docstring del modulo), o `None` se non resta nulla."""
    geometry = shapely.remove_repeated_points(footprint)
    if not geometry.is_valid:
        geometry = shapely.make_valid(geometry, method="structure", keep_collapsed=False)
    geometry = shapely.simplify(geometry, SIMPLIFY_TOLERANCE_M, preserve_topology=True)
    parts = [
        orient(_without_small_holes(part), sign=1.0)
        for part in _polygons(geometry)
        if part.area >= MIN_AREA_M2
    ]
    if not parts:
        return None
    result: Footprint = parts[0] if len(parts) == 1 else MultiPolygon(parts)
    # GEOS garantisce un risultato valido; lo si verifica comunque, perché un'impronta invalida
    # darebbe pareti compenetrate nella scena senza nessun errore visibile qui.
    if not result.is_valid:
        raise ValueError(f"footprint still invalid after repair: {shapely.is_valid_reason(result)}")
    return result
