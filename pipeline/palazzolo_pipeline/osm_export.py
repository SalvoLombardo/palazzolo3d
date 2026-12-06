"""GeoJSON derivati da OpenStreetMap, pubblicati sotto ODbL (M3.1.2, docs/data-pipeline.md).

Le geometrie degli edifici e delle strade sono costruite direttamente dai dati OSM: per la
licenza ODbL sono un *Derivative Database*. Per essere conformi in ogni interpretazione le
pubblichiamo nel repository (`pipeline/output/odbl/`), sotto ODbL 1.0, con l'avviso di
licenza e l'attribuzione. Sono anche comodi da aprire in QGIS per controllare i dati.

Scelte di formato (RFC 7946, la specifica di GeoJSON):
- coordinate WGS84 (longitudine, latitudine), arrotondate a 1e-7 gradi (circa 1 cm);
- anelli dei poligoni orientati secondo la "regola della mano destra": il bordo esterno in
  senso antiorario, i cortili in senso orario;
- feature ordinate per id OSM e JSON a formato fisso: due esecuzioni danno gli stessi byte.

Qui si convertono le geometrie così come sono in OSM. Pulizia (poligoni invalidi,
semplificazione) e altezze arrivano con M3.2.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path
from typing import Any

from palazzolo_pipeline.sources.overpass import OsmData, Relation

#: Decimali delle coordinate: 1e-7 gradi sono circa 1,1 cm in latitudine.
COORDINATE_DECIMALS = 7

type Point = tuple[float, float]
type Ring = list[Point]


@dataclass(frozen=True, slots=True)
class ExportReport:
    """Quante feature sono state scritte e quali elementi sono stati scartati, con il motivo."""

    buildings: int
    roads: int
    skipped: tuple[str, ...]


def building_features(data: OsmData) -> tuple[list[dict[str, Any]], list[str]]:
    """Edifici come feature GeoJSON: vie chiuse → `Polygon`, multipoligoni → `MultiPolygon`."""
    features: list[dict[str, Any]] = []
    skipped: list[str] = []
    for way_id, way in data.ways_with("building"):
        if way.nodes[0] != way.nodes[-1] or len(way.nodes) < 4:
            skipped.append(f"way/{way_id}: building way is not a closed ring")
            continue
        ring = _orient([data.nodes[ref] for ref in way.nodes], counterclockwise=True)
        features.append(_feature(f"way/{way_id}", "Polygon", [ring], way.tags))
    for relation_id, relation in data.relations_with("building"):
        try:
            polygons = multipolygon(data, relation)
        except ValueError as error:
            skipped.append(f"relation/{relation_id}: {error}")
            continue
        features.append(
            _feature(f"relation/{relation_id}", "MultiPolygon", polygons, relation.tags)
        )
    return features, skipped


def road_features(data: OsmData) -> list[dict[str, Any]]:
    """Strade come `LineString`, nel verso in cui sono disegnate in OSM."""
    return [
        _feature(f"way/{way_id}", "LineString", [data.nodes[ref] for ref in way.nodes], way.tags)
        for way_id, way in data.ways_with("highway")
    ]


def multipolygon(data: OsmData, relation: Relation) -> list[list[Ring]]:
    """Compone gli anelli di un multipoligono e assegna ogni cortile al suo bordo esterno.

    In OSM un anello può essere spezzato in più vie (un muro condiviso con un vicino, per
    esempio): le si unisce per gli estremi in comune finché l'anello si chiude. Poi ogni
    anello `inner` va nel poligono `outer` che lo contiene.
    """
    rings: dict[str, list[Ring]] = {"outer": [], "inner": []}
    for role in ("outer", "inner"):
        chains: list[list[int]] = []
        for member in relation.members:
            if member.type != "way" or member.role != role:
                continue
            way = data.ways.get(member.ref)
            if way is None:
                raise ValueError(f"member way/{member.ref} is missing from the snapshot")
            chains.append(list(way.nodes))
        for node_ring in _join_rings(chains):
            points = [data.nodes[ref] for ref in node_ring]
            rings[role].append(_orient(points, counterclockwise=role == "outer"))
    if not rings["outer"]:
        raise ValueError("multipolygon without outer rings")

    polygons: list[list[Ring]] = [[outer] for outer in rings["outer"]]
    for inner in rings["inner"]:
        container = next((polygon for polygon in polygons if _contains(polygon[0], inner[0])), None)
        if container is None:
            raise ValueError("inner ring outside every outer ring")
        container.append(inner)
    return polygons


def _join_rings(chains: list[list[int]]) -> list[list[int]]:
    """Unisce sequenze di nodi per gli estremi comuni finché ognuna si chiude in un anello."""
    pending = [chain for chain in chains if chain]
    rings: list[list[int]] = []
    while pending:
        ring = pending.pop(0)
        while ring[0] != ring[-1]:
            for index, chain in enumerate(pending):
                if chain[0] == ring[-1]:
                    ring += chain[1:]
                elif chain[-1] == ring[-1]:
                    ring += chain[-2::-1]
                else:
                    continue
                pending.pop(index)
                break
            else:
                raise ValueError(f"ring starting at node/{ring[0]} does not close")
        if len(ring) < 4:
            raise ValueError(f"ring starting at node/{ring[0]} has fewer than 3 corners")
        rings.append(ring)
    return rings


def _signed_area(ring: Ring) -> float:
    """Area con segno (formula del laccio): positiva se l'anello gira in senso antiorario."""
    return 0.5 * sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in pairwise(ring))


def _orient(ring: Ring, *, counterclockwise: bool) -> Ring:
    return ring if (_signed_area(ring) > 0) == counterclockwise else ring[::-1]


def _contains(ring: Ring, point: Point) -> bool:
    """Punto nel poligono con il metodo del raggio: conta quante volte un raggio verso est
    attraversa il bordo; dispari = dentro."""
    x, y = point
    inside = False
    for (x1, y1), (x2, y2) in pairwise(ring):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def _round(value: Any) -> Any:
    """Arrotonda le coordinate a qualunque profondità di annidamento."""
    if isinstance(value, float):
        return round(value, COORDINATE_DECIMALS)
    if isinstance(value, tuple | list):
        return [_round(item) for item in value]
    return value


def _feature(
    osm_id: str, geometry_type: str, coordinates: Any, tags: dict[str, str]
) -> dict[str, Any]:
    return {
        "type": "Feature",
        "id": osm_id,
        "geometry": {"type": geometry_type, "coordinates": _round(coordinates)},
        "properties": {"osm_id": osm_id, "tags": dict(tags)},
    }


def _compact(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def feature_collection(features: list[dict[str, Any]], *, date: str, attribution: str) -> bytes:
    """FeatureCollection a formato fisso, con fonte, data e licenza nei metadati.

    Una feature per riga: il file resta JSON valido, e in un diff ogni edificio o strada
    modificato è una riga sola, invece di un'unica riga da mezzo megabyte.
    """
    head = f'{{"attribution":{_compact(attribution)},"features":[\n'
    body = ",\n".join(_compact(feature) for feature in features)
    tail = f'\n],"license":"ODbL-1.0","osm_date":{_compact(date)},"type":"FeatureCollection"}}\n'
    return (head + body + tail).encode("utf-8")


#: Avviso di licenza nella forma raccomandata dalla ODbL stessa (ODbL 1.0, appendice).
LICENSE_TEXT = """\
Palazzolo Acreide 3D — GeoJSON derived from OpenStreetMap

The files in this directory (*.geojson) are a Derivative Database of OpenStreetMap,
made available under the Open Database License (ODbL) 1.0:
https://opendatacommons.org/licenses/odbl/1.0/

Any rights in individual contents of the database are licensed under the
Database Contents License: https://opendatacommons.org/licenses/dbcl/1.0/

Attribution: © OpenStreetMap contributors — https://www.openstreetmap.org/copyright

Source: OpenStreetMap data as of {date}, queried through the Overpass API
(query and checksum in pipeline/data/manifest.lock.json). Generated by
`palazzolo-pipeline extract-osm` (pipeline/palazzolo_pipeline/osm_export.py).

This license applies only to the files in this directory. The rest of the
Palazzolo Acreide 3D project keeps its own license.
"""


def export_odbl(data: OsmData, output_dir: Path, *, date: str, attribution: str) -> ExportReport:
    """Scrive `buildings.geojson`, `roads.geojson` e `LICENSE` in `output_dir`."""
    buildings, skipped = building_features(data)
    roads = road_features(data)
    output_dir.mkdir(parents=True, exist_ok=True)
    for name, features in (("buildings", buildings), ("roads", roads)):
        content = feature_collection(features, date=date, attribution=attribution)
        (output_dir / f"{name}.geojson").write_bytes(content)
    (output_dir / "LICENSE").write_text(LICENSE_TEXT.format(date=date), encoding="utf-8")
    return ExportReport(buildings=len(buildings), roads=len(roads), skipped=tuple(skipped))
