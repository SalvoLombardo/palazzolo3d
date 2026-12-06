"""Conversioni di coordinate: WGS84 → UTM 33N → scena (ADR-0003).

Stessa convenzione di `src/engine/geo/coordinates.ts`; le due implementazioni sono
verificate con gli stessi vettori di test (`tests/fixtures/geo-vectors.json`).

Convenzione della scena (in metri, origine fissata in `content/world.json`):

- x = Est - Est_origine (verso Est);
- y = quota - quota_origine (verso l'alto);
- z = -(Nord - Nord_origine): il Nord è -Z, perché Three.js è destrorso con Y in alto
  (glossario: "Sistema di coordinate").

Perché un'origine locale: le coordinate UTM valgono milioni di metri e la GPU lavora in
`float32` (circa 7 cifre significative): a 4 100 000 m la precisione sarebbe di mezzo metro.
Vicino all'origine, entro pochi km, è sub-millimetrica.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import cache

import numpy as np
import numpy.typing as npt
from pyproj import Transformer

WGS84 = "EPSG:4326"
UTM_33N = "EPSG:32633"


@dataclass(frozen=True, slots=True)
class SceneOrigin:
    """Punto UTM 33N (metri) che diventa (0, 0, 0) nella scena."""

    easting: float
    northing: float
    elevation: float


type Vector3 = tuple[float, float, float]


def utm_to_scene(origin: SceneOrigin, easting: float, northing: float, elevation: float) -> Vector3:
    """Da UTM 33N + quota (metri) a coordinate di scena (metri)."""
    return (
        easting - origin.easting,
        elevation - origin.elevation,
        -(northing - origin.northing),
    )


def scene_to_utm(origin: SceneOrigin, x: float, y: float, z: float) -> Vector3:
    """Inversa di `utm_to_scene`: restituisce (Est, Nord, quota)."""
    return (origin.easting + x, origin.northing - z, origin.elevation + y)


def azimuth_to_yaw(azimuth_deg: float) -> float:
    """Da azimut geografico (gradi, 0 = Nord, senso orario) a rotazione attorno a Y (radianti).

    In Three.js una rotazione positiva attorno a Y è antioraria vista dall'alto, mentre
    l'azimut cresce in senso orario: da qui il segno meno. Il risultato è normalizzato in
    (-π, π], così ogni orientamento ha un solo valore.
    """
    yaw = -math.radians(azimuth_deg)
    # `math.remainder` porta in [-π, π]; -π e π sono lo stesso orientamento: si sceglie π.
    # Stessa soglia assoluta del motore TypeScript, per decidere allo stesso modo i casi limite.
    normalized = math.remainder(yaw, math.tau)
    return math.pi if normalized <= -math.pi + 1e-9 else normalized


def azimuth_to_direction(azimuth_deg: float) -> Vector3:
    """Vettore unitario orizzontale nella direzione dell'azimut (Nord = (0, 0, -1))."""
    radians = math.radians(azimuth_deg)
    return (math.sin(radians), 0.0, -math.cos(radians))


@cache
def _wgs84_to_utm33() -> Transformer:
    # `always_xy=True`: ordine (longitudine, latitudine) come in GeoJSON e OSM. Senza, PROJ
    # seguirebbe l'ordine ufficiale di EPSG:4326 (latitudine prima): errore classico.
    return Transformer.from_crs(WGS84, UTM_33N, always_xy=True)


def lonlat_to_utm33(lon: float, lat: float) -> tuple[float, float]:
    """Da longitudine/latitudine WGS84 (gradi) a (Est, Nord) UTM 33N (metri)."""
    easting, northing = _wgs84_to_utm33().transform(lon, lat, errcheck=True)
    return (float(easting), float(northing))


@cache
def _transformer(source_crs: str, target_crs: str) -> Transformer:
    return Transformer.from_crs(source_crs, target_crs, always_xy=True)


def transform_point(source_crs: str, target_crs: str, x: float, y: float) -> tuple[float, float]:
    """Converte un punto (x = Est/longitudine, y = Nord/latitudine) tra due sistemi EPSG."""
    tx, ty = _transformer(source_crs, target_crs).transform(x, y, errcheck=True)
    return (float(tx), float(ty))


def transform_points(
    source_crs: str, target_crs: str, xs: npt.NDArray[np.float64], ys: npt.NDArray[np.float64]
) -> tuple[npt.NDArray[np.float64], npt.NDArray[np.float64]]:
    """Come `transform_point`, ma per array numpy interi (molto più veloce di un ciclo)."""
    tx, ty = _transformer(source_crs, target_crs).transform(xs, ys, errcheck=True)
    return (np.asarray(tx, dtype=np.float64), np.asarray(ty, dtype=np.float64))


def transform_coords(
    source_crs: str, target_crs: str, coords: npt.NDArray[np.float64]
) -> npt.NDArray[np.float64]:
    """Converte un array di punti di forma (N, 2) in una sola chiamata a PROJ.

    Stessa convenzione di `transform_point` (prima colonna Est/longitudine), ma vettoriale:
    per le migliaia di vertici degli edifici una chiamata per punto sarebbe lenta.
    """
    if coords.size == 0:
        return coords.reshape(0, 2)
    xs, ys = _transformer(source_crs, target_crs).transform(
        coords[:, 0], coords[:, 1], errcheck=True
    )
    return np.column_stack([xs, ys]).astype(np.float64)
