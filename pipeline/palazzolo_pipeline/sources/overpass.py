"""Dati OpenStreetMap da Overpass, riproducibili (M3.1.1, docs/data-pipeline.md).

Overpass è un servizio che risponde a query sul database di OSM. Due accorgimenti rendono
lo snapshot riproducibile come un file con checksum:

- **data fissa**: l'impostazione `[date:"…"]` chiede i dati *come erano* in quel momento,
  quindi le modifiche successive alla mappa non cambiano il risultato. Aggiornare OSM vuol
  dire cambiare la data in configurazione, con una PR dedicata;
- **normalizzazione**: la risposta contiene anche metadati che cambiano a ogni chiamata
  (l'istante dell'ultimo aggiornamento del database, la versione del server). Si tengono
  solo gli elementi, ordinati per tipo e id, in un JSON con formato fisso: lo sha256 nel
  lock (`data/manifest.lock.json`) descrive così i *dati*, non la singola risposta.

Licenza: i dati OSM sono sotto ODbL 1.0, con attribuzione "© OpenStreetMap contributors"
(docs/data-pipeline.md#licenze-e-attribuzioni).
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote, urlparse

from palazzolo_pipeline.geo import WGS84, transform_point
from palazzolo_pipeline.world import UtmBounds

#: Tempo massimo che il server può dedicare alla query (secondi): l'area è di pochi km².
QUERY_TIMEOUT_SECONDS = 90

_ISO_UTC = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
#: Ordine dei tipi nello snapshot: prima i nodi, poi le vie, poi le relazioni che le usano.
_TYPE_ORDER = {"node": 0, "way": 1, "relation": 2}


class OsmError(ValueError):
    """Snapshot OSM non valido o incoerente."""


@dataclass(frozen=True, slots=True)
class OsmConfig:
    """La sorgente OSM: dove interrogare, a quale data, con quale licenza."""

    id: str
    endpoint: str
    date: str
    license: str
    attribution: str

    @property
    def filename(self) -> str:
        return f"{self.id}.json"


@dataclass(frozen=True, slots=True)
class BBox:
    """Riquadro in gradi WGS84, nell'ordine di Overpass: sud, ovest, nord, est."""

    south: float
    west: float
    north: float
    east: float


def validate_date(date: str) -> str:
    """Le date di Overpass sono istanti UTC completi (`2026-12-01T00:00:00Z`)."""
    if not _ISO_UTC.fullmatch(date):
        raise OsmError(f"OSM date must look like 2026-12-01T00:00:00Z, got {date!r}")
    return date


def aoi_bbox(aoi: UtmBounds, crs: str) -> BBox:
    """Riquadro WGS84 che contiene l'area di interesse (rettangolo UTM).

    In gradi il rettangolo UTM non è più un rettangolo: i suoi lati sono leggermente curvi e
    inclinati (convergenza dei meridiani). Si prendono gli estremi dei quattro angoli e si
    arrotonda verso l'esterno a 1e-5 gradi (circa 1 m), così il riquadro contiene sempre
    l'area e il testo della query non dipende da cifre decimali instabili.
    """
    corners = [
        transform_point(crs, WGS84, easting, northing)
        for easting in (aoi.min_easting, aoi.max_easting)
        for northing in (aoi.min_northing, aoi.max_northing)
    ]
    lons = [lon for lon, _ in corners]
    lats = [lat for _, lat in corners]
    step = 1e5
    return BBox(
        south=math.floor(min(lats) * step) / step,
        west=math.floor(min(lons) * step) / step,
        north=math.ceil(max(lats) * step) / step,
        east=math.ceil(max(lons) * step) / step,
    )


def build_query(bbox: BBox, date: str) -> str:
    """Query Overpass QL: edifici (vie e multipoligoni) e strade, con tutti i loro nodi.

    `(._;>;)` aggiunge al risultato gli elementi referenziati (i nodi delle vie, le vie e i
    nodi dei multipoligoni): senza, le vie arriverebbero senza coordinate. `out body` ordina
    per id e include i tag ma non i metadati di modifica (autori, versioni): non servono, e
    contengono nomi utente.
    """
    validate_date(date)
    box = f"{bbox.south:.5f},{bbox.west:.5f},{bbox.north:.5f},{bbox.east:.5f}"
    return (
        f'[out:json][timeout:{QUERY_TIMEOUT_SECONDS}][date:"{date}"];\n'
        "(\n"
        f'  way["building"]({box});\n'
        f'  relation["building"]["type"="multipolygon"]({box});\n'
        f'  way["highway"]({box});\n'
        ");\n"
        "(._;>;);\n"
        "out body;\n"
    )


def query_url(endpoint: str, query: str) -> str:
    """URL GET della query: identifica lo snapshot nel lock (cambia la query → cambia l'URL)."""
    parsed = urlparse(endpoint)
    if parsed.scheme != "https" or not parsed.netloc:
        raise OsmError(f"Overpass endpoint must be an https:// URL, got {endpoint!r}")
    return f"{endpoint}?data={quote(query, safe='')}"


def normalize_snapshot(raw: bytes) -> bytes:
    """Tiene solo gli elementi, ordinati, in JSON a formato fisso (vedi docstring del modulo)."""
    try:
        document = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise OsmError(f"Overpass response is not JSON: {error}") from error
    if not isinstance(document, dict) or not isinstance(document.get("elements"), list):
        raise OsmError("Overpass response has no 'elements' list")
    remark = document.get("remark")
    if isinstance(remark, str) and remark:
        # Overpass segnala così timeout ed esaurimento della memoria: dati incompleti.
        raise OsmError(f"Overpass reported a problem: {remark}")
    elements = sorted(document["elements"], key=_element_key)
    content = {"elements": elements}
    return (
        json.dumps(content, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"
    ).encode("utf-8")


def _element_key(element: Any) -> tuple[int, int]:
    if not isinstance(element, dict):
        raise OsmError(f"OSM element is not an object: {element!r}")
    kind, element_id = element.get("type"), element.get("id")
    if kind not in _TYPE_ORDER or not isinstance(element_id, int) or isinstance(element_id, bool):
        raise OsmError(f"OSM element without a valid type and id: {element!r}")
    return (_TYPE_ORDER[kind], element_id)


@dataclass(frozen=True, slots=True)
class Way:
    nodes: tuple[int, ...]
    tags: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class Member:
    type: str
    ref: int
    role: str


@dataclass(frozen=True, slots=True)
class Relation:
    members: tuple[Member, ...]
    tags: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class OsmData:
    """Lo snapshot in strutture comode: nodi come (longitudine, latitudine) WGS84."""

    nodes: dict[int, tuple[float, float]]
    ways: dict[int, Way]
    relations: dict[int, Relation]

    def ways_with(self, key: str) -> list[tuple[int, Way]]:
        """Vie con il tag `key` (es. `building`), in ordine di id."""
        return sorted((i, w) for i, w in self.ways.items() if key in w.tags)

    def relations_with(self, key: str) -> list[tuple[int, Relation]]:
        return sorted((i, r) for i, r in self.relations.items() if key in r.tags)


def parse_osm(snapshot: bytes) -> OsmData:
    """Legge uno snapshot (normalizzato o no) e ne verifica la coerenza.

    Ogni via deve avere tutti i suoi nodi: un buco vorrebbe dire una query sbagliata, e un
    edificio con un vertice mancante avrebbe una forma falsa senza che nessuno se ne accorga.
    I membri delle relazioni si controllano quando si compongono i multipoligoni (M3.2.1).
    """
    document = json.loads(normalize_snapshot(snapshot))
    nodes: dict[int, tuple[float, float]] = {}
    ways: dict[int, Way] = {}
    relations: dict[int, Relation] = {}
    seen: dict[str, Mapping[int, object]] = {"node": nodes, "way": ways, "relation": relations}
    for element in document["elements"]:
        kind, element_id = element["type"], element["id"]
        where = f"{kind}/{element_id}"
        if element_id in seen[kind]:
            raise OsmError(f"{where} appears twice")
        tags = _tags(element.get("tags", {}), where)
        if kind == "node":
            nodes[element_id] = _coordinates(element, where)
        elif kind == "way":
            refs = element.get("nodes")
            if not isinstance(refs, list) or len(refs) < 2 or not all(_is_id(r) for r in refs):
                raise OsmError(f"{where} must list at least two node ids")
            ways[element_id] = Way(nodes=tuple(refs), tags=tags)
        else:
            relations[element_id] = Relation(members=_members(element, where), tags=tags)

    for way_id, way in ways.items():
        missing = sorted({ref for ref in way.nodes if ref not in nodes})
        if missing:
            raise OsmError(f"way/{way_id} references missing node(s): {missing[:5]}")
    return OsmData(nodes=nodes, ways=ways, relations=relations)


def _is_id(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _tags(raw: object, where: str) -> dict[str, str]:
    if not isinstance(raw, dict) or not all(
        isinstance(k, str) and isinstance(v, str) for k, v in raw.items()
    ):
        raise OsmError(f"{where} has invalid tags")
    return dict(raw)


def _coordinates(element: dict[str, Any], where: str) -> tuple[float, float]:
    lon, lat = element.get("lon"), element.get("lat")
    valid = (
        isinstance(lon, int | float)
        and isinstance(lat, int | float)
        and not isinstance(lon, bool)
        and not isinstance(lat, bool)
        and -180 <= lon <= 180
        and -90 <= lat <= 90
    )
    if not valid:
        raise OsmError(f"{where} has invalid coordinates: lon={lon!r}, lat={lat!r}")
    return (float(lon), float(lat))  # type: ignore[arg-type]


def _members(element: dict[str, Any], where: str) -> tuple[Member, ...]:
    raw = element.get("members")
    if not isinstance(raw, list) or not raw:
        raise OsmError(f"{where} must have members")
    members: list[Member] = []
    for item in raw:
        if (
            not isinstance(item, dict)
            or item.get("type") not in _TYPE_ORDER
            or not _is_id(item.get("ref"))
            or not isinstance(item.get("role"), str)
        ):
            raise OsmError(f"{where} has an invalid member: {item!r}")
        members.append(Member(type=item["type"], ref=item["ref"], role=item["role"]))
    return tuple(members)
