"""Configurazione della pipeline, letta da un file TOML.

Perché TOML: è leggibile, supporta commenti ed è nella libreria standard (`tomllib`),
quindi non aggiunge dipendenze. La configurazione viene convalidata subito, al caricamento:
un errore di battitura deve fermare la pipeline all'inizio, non a metà di un'elaborazione.
"""

from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse

from palazzolo_pipeline.sources.overpass import OsmConfig, OsmError, validate_date

# Sistema di riferimento di lavoro: WGS 84 / UTM fuso 33N (ADR-0003).
WORKING_CRS = "EPSG:32633"


_SOURCE_ID = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_CRS = re.compile(r"^EPSG:\d+$")
_SOURCE_KINDS = frozenset({"dem"})


class ConfigError(ValueError):
    """La configurazione non è valida. Il messaggio indica cosa correggere."""


@dataclass(frozen=True, slots=True)
class SourceConfig:
    """Un file da scaricare (per ora i riquadri del DEM), con licenza e copertura."""

    id: str
    kind: str
    url: str
    license: str
    attribution: str
    #: Sistema di riferimento del file e sua copertura (min Est, min Nord, max Est, max Nord):
    #: permettono di verificare che l'area di interesse sia coperta senza scaricare nulla.
    crs: str
    bounds: tuple[float, float, float, float]

    @property
    def filename(self) -> str:
        return PurePosixPath(urlparse(self.url).path).name


@dataclass(frozen=True, slots=True)
class PipelineConfig:
    """Parametri di elaborazione, già convalidati.

    Le zone e l'area di interesse non stanno qui ma in `content/world.json` (M2.2.1): sono
    dati del mondo, condivisi con il sito; qui restano fonti e parametri della pipeline.
    """

    crs: str
    sources: tuple[SourceConfig, ...]
    #: Snapshot OpenStreetMap da Overpass (M3.1.1); assente se la configurazione non lo chiede.
    osm: OsmConfig | None = None


def load_config(path: Path) -> PipelineConfig:
    """Legge e convalida il file di configurazione."""
    try:
        with path.open("rb") as file:
            raw = tomllib.load(file)
    except FileNotFoundError as error:
        raise ConfigError(f"Configuration file not found: {path}") from error
    except tomllib.TOMLDecodeError as error:
        raise ConfigError(f"Invalid TOML in {path}: {error}") from error
    return parse_config(raw)


def parse_config(raw: dict[str, object]) -> PipelineConfig:
    """Convalida un dizionario (già letto dal TOML) e lo trasforma in `PipelineConfig`."""
    crs = raw.get("crs")
    if crs != WORKING_CRS:
        # Il sistema di coordinate non è un parametro libero: l'intera catena (motore
        # compreso) assume EPSG:32633. Cambiarlo richiede un nuovo ADR, non una modifica qui.
        raise ConfigError(f"'crs' must be '{WORKING_CRS}' (ADR-0003), got {crs!r}")

    raw_sources = raw.get("sources", [])
    if not isinstance(raw_sources, list):
        raise ConfigError("'sources' must be a list of [[sources]] tables")
    sources = tuple(_parse_source(index, item) for index, item in enumerate(raw_sources))
    ids = [source.id for source in sources]
    duplicates = sorted({source_id for source_id in ids if ids.count(source_id) > 1})
    if duplicates:
        raise ConfigError(f"Duplicate source id(s): {', '.join(duplicates)}")
    osm = _parse_osm(raw["osm"]) if "osm" in raw else None
    if osm is not None and osm.id in ids:
        raise ConfigError(f"Duplicate source id(s): {osm.id}")
    return PipelineConfig(crs=crs, sources=sources, osm=osm)


def _parse_osm(item: object) -> OsmConfig:
    if not isinstance(item, dict):
        raise ConfigError("osm must be a table")

    def text(key: str) -> str:
        value = item.get(key)
        if not isinstance(value, str) or not value:
            raise ConfigError(f"osm.{key} must be a non-empty string")
        return value

    source_id = text("id")
    if not _SOURCE_ID.fullmatch(source_id):
        raise ConfigError(f"osm.id must be a kebab-case slug, got {source_id!r}")
    endpoint = text("endpoint")
    parsed = urlparse(endpoint)
    if parsed.scheme != "https" or not parsed.netloc or parsed.query:
        raise ConfigError("osm.endpoint must be an https:// URL without a query string")
    try:
        date = validate_date(text("date"))
    except OsmError as error:
        raise ConfigError(f"osm.date: {error}") from error
    return OsmConfig(
        id=source_id,
        endpoint=endpoint,
        date=date,
        license=text("license"),
        attribution=text("attribution"),
    )


def _parse_source(index: int, item: object) -> SourceConfig:
    where = f"sources[{index}]"
    if not isinstance(item, dict):
        raise ConfigError(f"{where} must be a table")

    def text(key: str) -> str:
        value = item.get(key)
        if not isinstance(value, str) or not value:
            raise ConfigError(f"{where}.{key} must be a non-empty string")
        return value

    source_id = text("id")
    if not _SOURCE_ID.fullmatch(source_id):
        raise ConfigError(f"{where}.id must be a kebab-case slug, got {source_id!r}")
    kind = text("kind")
    if kind not in _SOURCE_KINDS:
        raise ConfigError(f"{where}.kind must be one of {sorted(_SOURCE_KINDS)}, got {kind!r}")
    url = text("url")
    parsed = urlparse(url)
    # Solo HTTPS: niente download in chiaro, né schemi come file:// che leggerebbero dal disco.
    if parsed.scheme != "https" or not parsed.netloc or not PurePosixPath(parsed.path).name:
        raise ConfigError(f"{where}.url must be an https:// URL ending with a file name")
    crs = text("crs")
    if not _CRS.fullmatch(crs):
        raise ConfigError(f"{where}.crs must look like 'EPSG:32632', got {crs!r}")
    bounds = item.get("bounds")
    if (
        not isinstance(bounds, list)
        or len(bounds) != 4
        or not all(isinstance(v, int | float) and not isinstance(v, bool) for v in bounds)
        or not (bounds[0] < bounds[2] and bounds[1] < bounds[3])
    ):
        raise ConfigError(f"{where}.bounds must be [min_e, min_n, max_e, max_n] with min < max")
    return SourceConfig(
        id=source_id,
        kind=kind,
        url=url,
        license=text("license"),
        attribution=text("attribution"),
        crs=crs,
        bounds=(float(bounds[0]), float(bounds[1]), float(bounds[2]), float(bounds[3])),
    )
