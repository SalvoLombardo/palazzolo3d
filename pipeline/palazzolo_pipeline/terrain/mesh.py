"""Mesh del terreno per zona: TIN adattiva con gonne sui bordi (M2.3.2, ADR-0010).

Dal raster di lavoro (M2.3.1) a una mesh di triangoli pronta per il GLB (M2.3.3).

Una griglia regolare userebbe due triangoli per ogni cella da 10 m, anche dove il terreno è
piatto. Una **TIN** (glossario: "TIN") mette vertici solo dove servono: si parte dai nodi del
bordo, si triangola, si misura in ogni nodo del raster di quanto la superficie triangolata si
discosta dalla quota vera, si aggiunge il nodo peggiore di ogni triangolo e si ripete finché
l'errore massimo scende sotto la soglia. È l'idea dell'inserimento greedy di Garland e
Heckbert; la triangolazione di Delaunay la calcola scipy.

Due scelte garantiscono che zone adiacenti combacino senza fessure:

- **tutti i nodi del bordo** restano vertici: sul lato in comune due zone hanno gli stessi
  vertici (stesse coordinate, perché la griglia è allineata ai multipli di 10 m) e quindi gli
  stessi spigoli. La TIN semplifica solo l'interno;
- **le normali vengono dal raster** (differenze centrali, con l'anello di nodi in più oltre il
  confine) e non dai triangoli: un vertice di bordo ha la stessa normale in entrambe le zone,
  così la luce non disegna una cucitura.

Le **gonne** (glossario: "Gonne") sono una striscia verticale che scende dal bordo: se tra due
zone restasse comunque una fessura (arrotondamenti, o in futuro livelli di dettaglio diversi
tra zone vicine) si vedrebbe la gonna, del colore del terreno, invece del vuoto.

Convenzioni di uscita (glossario: "Vertici, triangoli e indici", "Normali"):

- coordinate di scena (ADR-0003): x = Est, y = quota, z = Sud, in metri dall'origine;
- triangoli in senso **antiorario visti dall'alto** (dalla parte della normale): è il lato
  "davanti" per Three.js, l'unico disegnato con `side: FrontSide`;
- prima i vertici della superficie, poi quelli delle gonne (stesso ordine per i triangoli),
  così chi usa la mesh può distinguerli senza attributi in più.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt
from scipy.spatial import Delaunay

from palazzolo_pipeline.geo import SceneOrigin
from palazzolo_pipeline.terrain.raster import MARGIN_NODES, Elevations, NodeGrid

#: Errore verticale massimo della TIN rispetto al raster, in metri: il valore previsto per le
#: piazze (docs/data-pipeline.md). Sulle zone reali costa solo il 20-40% di triangoli in più
#: rispetto a 0,5 m, perché gran parte dei vertici sono comunque i nodi del bordo.
DEFAULT_MAX_ERROR = 0.25
#: Profondità delle gonne, in metri: copre la fessura più grande che ci aspettiamo, cioè
#: l'errore massimo previsto per il terreno di contorno (2 m, docs/data-pipeline.md).
DEFAULT_SKIRT_DEPTH = 2.0

type Float32Array = npt.NDArray[np.float32]
type IndexArray = npt.NDArray[np.uint32]
type Int64Array = npt.NDArray[np.int64]
type Float64Array = npt.NDArray[np.float64]


class MeshError(ValueError):
    """La griglia o i parametri non permettono di costruire la mesh."""


@dataclass(frozen=True, slots=True)
class Tin:
    """Risultato della triangolazione, in coordinate di griglia (colonna, riga) della zona."""

    #: Nodi scelti come vertici: indici (riga, colonna) nella griglia della zona.
    nodes: Int64Array
    #: Terne di indici in `nodes`, senza un verso garantito.
    triangles: Int64Array
    #: Errore verticale massimo misurato sui nodi del raster, in metri.
    max_error: float


@dataclass(frozen=True, slots=True)
class TerrainMesh:
    """Mesh indicizzata del terreno di una zona, in coordinate di scena."""

    positions: Float32Array  # (n, 3)
    normals: Float32Array  # (n, 3), unitarie
    triangles: IndexArray  # (m, 3), indici in `positions`
    #: I primi `surface_vertices` vertici e `surface_triangles` triangoli sono la superficie;
    #: i restanti sono le gonne.
    surface_vertices: int
    surface_triangles: int
    max_error: float


def adaptive_tin(heights: Elevations, max_error: float) -> Tin:
    """TIN dei nodi di `heights` con errore verticale massimo `max_error` (metri).

    Si triangola in coordinate di griglia (numeri interi): i calcoli geometrici di Qhull sono
    esatti e i punti allineati sul bordo non si perdono per arrotondamento.
    """
    if not max_error > 0:
        raise MeshError(f"max_error must be positive, got {max_error}")
    height, width = heights.shape
    if height < 2 or width < 2:
        raise MeshError(f"A terrain mesh needs at least 2x2 nodes, got {width}x{height}")

    rows, cols = np.mgrid[0:height, 0:width]
    points = np.column_stack([cols.ravel(), rows.ravel()]).astype(np.float64)
    elevation = heights.ravel().astype(np.float64)
    on_border = (rows == 0) | (rows == height - 1) | (cols == 0) | (cols == width - 1)
    selected = np.flatnonzero(on_border.ravel())

    while True:
        triangulation = Delaunay(points[selected])
        if len(triangulation.coplanar):
            raise MeshError("Qhull dropped some vertices: degenerate grid")  # pragma: no cover
        triangle_of = triangulation.find_simplex(points)
        if (triangle_of < 0).any():
            raise MeshError("Some grid nodes fall outside the triangulation")  # pragma: no cover
        error = np.abs(
            _interpolate(triangulation, points, triangle_of, elevation[selected]) - elevation
        )
        too_far = np.flatnonzero(error > max_error)
        if too_far.size == 0:
            break
        # Il nodo peggiore di ciascun triangolo, non solo il peggiore in assoluto: lo stesso
        # risultato in molte meno iterazioni. `lexsort` ordina per triangolo e poi per errore
        # decrescente, a parità di errore vince l'indice più basso: l'esito è deterministico.
        order = too_far[np.lexsort((-error[too_far], triangle_of[too_far]))]
        groups = triangle_of[order]
        first_of_group = np.r_[True, groups[1:] != groups[:-1]]
        selected = np.union1d(selected, order[first_of_group])

    nodes = np.column_stack([selected // width, selected % width]).astype(np.int64)
    return Tin(
        nodes=nodes,
        triangles=triangulation.simplices.astype(np.int64),
        max_error=float(error.max()),
    )


def _interpolate(
    triangulation: Delaunay,
    points: Float64Array,
    triangle_of: npt.NDArray[np.integer[Any]],
    vertex_values: Float64Array,
) -> Float64Array:
    """Valore della superficie triangolata in ogni punto, con le coordinate baricentriche.

    Le coordinate baricentriche dicono "quanto" di ciascun vertice c'è nel punto (tre pesi
    che sommano a 1): la quota interpolata è la media pesata delle quote dei vertici. Qhull
    fornisce già, per ogni triangolo, la matrice che le calcola (`transform`).
    """
    transform = triangulation.transform[triangle_of]
    partial = np.einsum("nij,nj->ni", transform[:, :2], points - transform[:, 2])
    weights = np.column_stack([partial, 1 - partial.sum(axis=1)])
    corners = vertex_values[triangulation.simplices[triangle_of]]
    return np.asarray((weights * corners).sum(axis=1), dtype=np.float64)


def build_terrain_mesh(
    elevations: Elevations,
    grid: NodeGrid,
    origin: SceneOrigin,
    *,
    max_error: float = DEFAULT_MAX_ERROR,
    skirt_depth: float = DEFAULT_SKIRT_DEPTH,
    margin_nodes: int = MARGIN_NODES,
) -> TerrainMesh:
    """Mesh della zona dal suo raster di lavoro (con `margin_nodes` anelli oltre il confine)."""
    if margin_nodes < 1:
        raise MeshError("The working raster needs a margin ring to compute border normals")
    if not skirt_depth > 0:
        raise MeshError(f"skirt_depth must be positive, got {skirt_depth}")
    m = margin_nodes
    tin = adaptive_tin(elevations[m:-m, m:-m], max_error)
    rows = tin.nodes[:, 0] + m  # indici nel raster completo, margine compreso
    cols = tin.nodes[:, 1] + m

    eastings = grid.west + cols * grid.cell
    northings = grid.north - rows * grid.cell
    heights = elevations[rows, cols].astype(np.float64)
    positions = np.column_stack(
        [
            eastings - origin.easting,
            heights - origin.elevation,
            -(northings - origin.northing),
        ]
    )
    normals = _raster_normals(elevations, grid.cell, rows, cols)
    triangles = _counter_clockwise_from_above(tin.triangles, positions)

    skirt_positions, skirt_normals, skirt_triangles = _skirts(
        positions, normals, triangles, skirt_depth
    )
    return TerrainMesh(
        positions=np.vstack([positions, skirt_positions]).astype(np.float32),
        normals=np.vstack([normals, skirt_normals]).astype(np.float32),
        triangles=np.vstack([triangles, skirt_triangles]).astype(np.uint32),
        surface_vertices=len(positions),
        surface_triangles=len(triangles),
        max_error=tin.max_error,
    )


def _raster_normals(
    elevations: Elevations, cell: float, rows: Int64Array, cols: Int64Array
) -> Float64Array:
    """Normali unitarie nei nodi dati, dalla pendenza del raster (differenze centrali).

    La pendenza verso Est è la differenza tra il vicino a Est e quello a Ovest divisa per
    20 m; verso Nord, tra il vicino a Nord (riga precedente) e quello a Sud. Per una
    superficie y = f(x, z) la normale è (-df/dx, 1, -df/dz) normalizzata; con z = -Nord,
    df/dz = -pendenza Nord.
    """
    grid = elevations.astype(np.float64)
    slope_east = (grid[rows, cols + 1] - grid[rows, cols - 1]) / (2 * cell)
    slope_north = (grid[rows - 1, cols] - grid[rows + 1, cols]) / (2 * cell)
    normals = np.column_stack([-slope_east, np.ones_like(slope_east), slope_north])
    return np.asarray(normals / np.linalg.norm(normals, axis=1, keepdims=True), dtype=np.float64)


def _counter_clockwise_from_above(triangles: Int64Array, positions: Float64Array) -> Int64Array:
    """Riordina i vertici di ogni triangolo perché la sua normale geometrica punti in alto.

    Three.js considera "davanti" la faccia i cui vertici appaiono in senso antiorario a chi
    guarda; il prodotto vettoriale (b - a) x (c - a) di un triangolo così ordinato ha y > 0.
    """
    a, b, c = (positions[triangles[:, i]] for i in range(3))
    up = np.cross(b - a, c - a)[:, 1]
    result = triangles.copy()
    flip = up < 0
    result[flip] = result[flip][:, [0, 2, 1]]
    return result


def _skirts(
    positions: Float64Array, normals: Float64Array, triangles: Int64Array, depth: float
) -> tuple[Float64Array, Float64Array, Int64Array]:
    """Gonne: ogni spigolo di bordo diventa un rettangolo verticale profondo `depth` metri.

    Uno spigolo è di bordo se compare in un solo triangolo. Ogni vertice di bordo ha un gemello
    `depth` metri più in basso, con la stessa normale: la gonna è illuminata come il terreno
    che le sta sopra e non si nota. I due triangoli del rettangolo percorrono lo spigolo in
    verso opposto al triangolo di superficie, come fanno due triangoli vicini con lo stesso
    orientamento: così la faccia "davanti" della gonna guarda verso l'esterno della zona.
    """
    edges = np.concatenate([triangles[:, [0, 1]], triangles[:, [1, 2]], triangles[:, [2, 0]]])
    seen = {(int(a), int(b)) for a, b in edges}
    border = np.array([(a, b) for a, b in seen if (b, a) not in seen], dtype=np.int64)
    border = border[np.lexsort((border[:, 1], border[:, 0]))]  # ordine stabile tra esecuzioni

    border_vertices = np.unique(border)
    twin = np.full(len(positions), -1, dtype=np.int64)
    twin[border_vertices] = len(positions) + np.arange(len(border_vertices))

    skirt_positions = positions[border_vertices].copy()
    skirt_positions[:, 1] -= depth
    a, b = border[:, 0], border[:, 1]
    skirt_triangles = np.concatenate(
        [np.column_stack([b, a, twin[a]]), np.column_stack([b, twin[a], twin[b]])]
    )
    return skirt_positions, normals[border_vertices].copy(), skirt_triangles
