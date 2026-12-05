"""Configurazione della pipeline, letta da un file TOML.

Perché TOML: è leggibile, supporta commenti ed è nella libreria standard (`tomllib`),
quindi non aggiunge dipendenze. La configurazione viene convalidata subito, al caricamento:
un errore di battitura deve fermare la pipeline all'inizio, non a metà di un'elaborazione.
"""

from __future__ import annotations

import tomllib
from dataclasses import dataclass
from pathlib import Path

# Sistema di riferimento di lavoro: WGS 84 / UTM fuso 33N (ADR-0003).
WORKING_CRS = "EPSG:32633"


class ConfigError(ValueError):
    """La configurazione non è valida. Il messaggio indica cosa correggere."""


@dataclass(frozen=True, slots=True)
class PipelineConfig:
    """Parametri di elaborazione, già convalidati.

    Le zone e l'area di interesse non stanno qui ma in `content/world.json` (M2.2.1): sono
    dati del mondo, condivisi con il sito; qui restano fonti e parametri della pipeline.
    """

    crs: str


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

    return PipelineConfig(crs=crs)
