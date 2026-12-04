"""Configurazione della pipeline, letta da un file TOML.

Perché TOML: è leggibile, supporta commenti ed è nella libreria standard (`tomllib`),
quindi non aggiunge dipendenze. La configurazione viene convalidata subito, al caricamento:
un errore di battitura deve fermare la pipeline all'inizio, non a metà di un'elaborazione.
"""

from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass
from pathlib import Path

# Sistema di riferimento di lavoro: WGS 84 / UTM fuso 33N (ADR-0003).
WORKING_CRS = "EPSG:32633"

_ZONE_ID = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


class ConfigError(ValueError):
    """La configurazione non è valida. Il messaggio indica cosa correggere."""


@dataclass(frozen=True, slots=True)
class ZoneConfig:
    """Una zona del mondo (vedi docs/architecture.md §6), identificata da uno slug."""

    id: str


@dataclass(frozen=True, slots=True)
class PipelineConfig:
    """Configurazione completa e già convalidata."""

    crs: str
    zones: tuple[ZoneConfig, ...]

    def zone(self, zone_id: str) -> ZoneConfig:
        """Restituisce la zona richiesta o solleva `ConfigError` se non esiste."""
        for zone in self.zones:
            if zone.id == zone_id:
                return zone
        known = ", ".join(z.id for z in self.zones)
        raise ConfigError(f"Unknown zone '{zone_id}'. Known zones: {known}")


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

    raw_zones = raw.get("zones")
    if not isinstance(raw_zones, list) or not raw_zones:
        raise ConfigError("'zones' must be a non-empty list of [[zones]] tables")

    zones: list[ZoneConfig] = []
    for index, item in enumerate(raw_zones):
        if not isinstance(item, dict):
            raise ConfigError(f"zones[{index}] must be a table")
        zone_id = item.get("id")
        if not isinstance(zone_id, str) or not _ZONE_ID.fullmatch(zone_id):
            raise ConfigError(f"zones[{index}].id must be a kebab-case slug, got {zone_id!r}")
        if any(zone.id == zone_id for zone in zones):
            raise ConfigError(f"Duplicate zone id '{zone_id}'")
        zones.append(ZoneConfig(id=zone_id))

    return PipelineConfig(crs=crs, zones=tuple(zones))
