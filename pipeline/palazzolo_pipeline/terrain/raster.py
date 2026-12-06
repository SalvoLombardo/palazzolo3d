"""Raster di lavoro per zona: riproiezione, ritaglio e ricampionamento del DEM (M2.3.1).

Il DEM (TINITALY) è in UTM fuso 32N; il mondo in UTM 33N (ADR-0003). Per ogni zona si
costruisce una griglia regolare in UTM 33N e si campiona il DEM sui suoi nodi con
interpolazione bilineare **puntuale**: ogni nodo viene convertito nel sistema del DEM
(pyproj) e la quota è interpolata tra i quattro pixel che lo circondano.

Perché non `rasterio.warp.reproject` (GDAL): tra i due fusi la scala cambia di circa lo 0,7%,
e in quel caso il bilineare di GDAL media su un'area più larga di un pixel invece di
interpolare nel punto. Su un piano inclinato noto sbagliava fino a 2-3 cm; il campionamento
puntuale è esatto (test con DEM sintetico) e si legge in poche righe. rasterio resta lo
strumento per leggere e scrivere i GeoTIFF.

Scelte che contano più avanti, per la mesh (M2.3.2):

- **nodi, non celle**: ogni valore del raster è la quota in un punto (il centro del pixel),
  e i centri cadono su multipli esatti del passo (10 m). I confini delle zone sono anch'essi
  multipli di 10 m (`content/world.json`): due zone adiacenti hanno quindi esattamente gli
  stessi nodi sul lato in comune, e le loro mesh possono combaciare senza fessure;
- **un anello di nodi in più** oltre il confine: serve a calcolare le normali dei bordi con
  i vicini veri, così la luce non mostra una "cucitura" tra una zona e l'altra.
"""

from __future__ import annotations

import math
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import numpy.typing as npt
import rasterio
from affine import Affine
from rasterio.crs import CRS
from rasterio.windows import Window

from palazzolo_pipeline.geo import UTM_33N, transform_points
from palazzolo_pipeline.world import UtmBounds

#: Passo della griglia di lavoro, in metri: quello del DEM sorgente. Un passo più fitto non
#: aggiungerebbe informazione, solo punti interpolati.
CELL_SIZE = 10.0
#: Anelli di nodi oltre il confine della zona (vedi docstring del modulo).
MARGIN_NODES = 1

type Elevations = npt.NDArray[np.float32]


class RasterError(ValueError):
    """Il DEM non copre la zona o non è leggibile."""


@dataclass(frozen=True, slots=True)
class NodeGrid:
    """Griglia di nodi in UTM 33N: `width` x `height` punti a passo `cell`.

    Il nodo (riga 0, colonna 0) è l'angolo Nord-Ovest, come nei raster: le righe crescono
    verso Sud, le colonne verso Est.
    """

    west: float  # Est del primo nodo (colonna 0)
    north: float  # Nord del primo nodo (riga 0)
    width: int
    height: int
    cell: float

    @property
    def transform(self) -> Affine:
        # La trasformazione affine dei raster descrive l'angolo del pixel, non il centro:
        # il pixel di centro (west, north) parte mezzo passo più a Nord-Ovest.
        half = self.cell / 2
        return Affine(self.cell, 0.0, self.west - half, 0.0, -self.cell, self.north + half)

    def node(self, row: int, col: int) -> tuple[float, float]:
        """Coordinate UTM 33N (Est, Nord) del nodo."""
        return (self.west + col * self.cell, self.north - row * self.cell)


def zone_grid(
    bounds: UtmBounds, cell: float = CELL_SIZE, margin_nodes: int = MARGIN_NODES
) -> NodeGrid:
    """Griglia che copre la zona più `margin_nodes` anelli, allineata ai multipli di `cell`."""
    west = math.floor(bounds.min_easting / cell) * cell - margin_nodes * cell
    east = math.ceil(bounds.max_easting / cell) * cell + margin_nodes * cell
    south = math.floor(bounds.min_northing / cell) * cell - margin_nodes * cell
    north = math.ceil(bounds.max_northing / cell) * cell + margin_nodes * cell
    return NodeGrid(
        west=west,
        north=north,
        width=round((east - west) / cell) + 1,
        height=round((north - south) / cell) + 1,
        cell=cell,
    )


def dataset_uri(path: Path) -> str:
    """Percorso leggibile da rasterio: un GeoTIFF, oppure il primo `.tif` dentro uno zip.

    GDAL legge direttamente dentro lo zip (`zip://…!membro`): non serve estrarre 100 MB.
    """
    if path.suffix.lower() != ".zip":
        return str(path)
    with zipfile.ZipFile(path) as archive:
        members = sorted(name for name in archive.namelist() if name.lower().endswith(".tif"))
    if not members:
        raise RasterError(f"No GeoTIFF inside {path}")
    return f"zip://{path}!{members[0]}"


def sample_dem(sources: list[Path], grid: NodeGrid) -> Elevations:
    """Quote del DEM sui nodi della griglia (metri s.l.m.), interpolazione bilineare.

    Con più fonti, ciascuna riempie i nodi che copre. Se un nodo resta senza quota la
    funzione fallisce: un buco nel terreno va risolto nei dati, non nascosto.
    """
    rows, cols = np.mgrid[0 : grid.height, 0 : grid.width]
    eastings = grid.west + cols * grid.cell
    northings = grid.north - rows * grid.cell
    destination = np.full((grid.height, grid.width), np.nan, dtype=np.float64)
    for source in sources:
        with rasterio.open(dataset_uri(source)) as dataset:
            band = _sample_dataset(dataset, eastings, northings)
        fill = np.isnan(destination) & ~np.isnan(band)
        destination[fill] = band[fill]
    missing = int(np.isnan(destination).sum())
    if missing:
        raise RasterError(f"The DEM sources leave {missing} grid nodes without elevation")
    return destination.astype(np.float32)


def _sample_dataset(
    dataset: Any, eastings: npt.NDArray[np.float64], northings: npt.NDArray[np.float64]
) -> npt.NDArray[np.float64]:
    """Bilineare puntuale di un dataset rasterio sui punti dati in UTM 33N (NaN = non coperto)."""
    xs, ys = transform_points(UTM_33N, dataset.crs.to_string(), eastings, northings)
    # Posizione frazionaria in pixel, rispetto ai CENTRI dei pixel (da qui il -0,5): il valore
    # di un pixel del DEM è la quota nel suo centro.
    cols, rows = ~dataset.transform @ (xs, ys)
    cols = np.asarray(cols) - 0.5
    rows = np.asarray(rows) - 0.5
    col0 = np.floor(cols).astype(np.int64)
    row0 = np.floor(rows).astype(np.int64)

    # Si legge solo la finestra che serve (un riquadro TINITALY intero sono 100 MB).
    left, top = max(int(col0.min()), 0), max(int(row0.min()), 0)
    right = min(int(col0.max()) + 2, dataset.width)
    bottom = min(int(row0.max()) + 2, dataset.height)
    result = np.full(eastings.shape, np.nan)
    if right <= left or bottom <= top:
        return result
    window = Window(left, top, right - left, bottom - top)
    data = dataset.read(1, window=window).astype(np.float64)
    if dataset.nodata is not None:
        data[data == dataset.nodata] = np.nan

    inside = (col0 >= left) & (col0 + 1 < right) & (row0 >= top) & (row0 + 1 < bottom)
    c, r = col0[inside] - left, row0[inside] - top
    fc, fr = cols[inside] - col0[inside], rows[inside] - row0[inside]
    # Media pesata dei quattro vicini: se uno è senza dati, il risultato è NaN (buco).
    result[inside] = (
        data[r, c] * (1 - fc) * (1 - fr)
        + data[r, c + 1] * fc * (1 - fr)
        + data[r + 1, c] * (1 - fc) * fr
        + data[r + 1, c + 1] * fc * fr
    )
    return result


def write_raster(path: Path, elevations: Elevations, grid: NodeGrid) -> None:
    """Scrive il raster di lavoro: GeoTIFF Float32, EPSG:32633, compressione DEFLATE.

    Si apre in QGIS per controllare a occhio il ritaglio. Nessun metadato variabile (date,
    nomi di macchina): lo stesso input produce gli stessi byte (M2.3.3).
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=grid.width,
        height=grid.height,
        count=1,
        dtype="float32",
        crs=CRS.from_string(UTM_33N),
        transform=grid.transform,
        compress="deflate",
        predictor=3,  # predittore per numeri in virgola mobile: file più piccoli
    ) as dataset:
        dataset.write(elevations, 1)


def read_raster(path: Path) -> tuple[Elevations, NodeGrid]:
    with rasterio.open(path) as dataset:
        transform = dataset.transform
        cell = float(transform.a)
        grid = NodeGrid(
            west=float(transform.c) + cell / 2,
            north=float(transform.f) - cell / 2,
            width=dataset.width,
            height=dataset.height,
            cell=cell,
        )
        return dataset.read(1).astype(np.float32), grid
