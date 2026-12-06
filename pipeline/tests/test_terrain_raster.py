"""Raster di lavoro per zona (M2.3.1), verificati con un DEM sintetico a piano inclinato."""

from __future__ import annotations

import zipfile
from pathlib import Path

import numpy as np
import pytest
import rasterio
from affine import Affine
from rasterio.crs import CRS

from palazzolo_pipeline.geo import UTM_33N, transform_point
from palazzolo_pipeline.terrain.raster import (
    NodeGrid,
    RasterError,
    dataset_uri,
    read_raster,
    sample_dem,
    write_raster,
    zone_grid,
)
from palazzolo_pipeline.world import UtmBounds

UTM_32N = "EPSG:32632"
ZONE = UtmBounds(491380, 4101590, 491590, 4101810)  # Piazza del Popolo


def plane(easting32: float, northing32: float) -> float:
    """Piano inclinato noto, definito nelle coordinate del DEM sorgente (UTM 32N)."""
    return 600.0 + 0.02 * (easting32 - 1_020_000) - 0.03 * (northing32 - 4_110_000)


def write_synthetic_dem(path: Path, *, nodata_block: bool = False) -> None:
    """DEM a 10 m in UTM 32N attorno a Palazzolo, con le quote del piano."""
    west, north, size, cell = 1_022_000.0, 4_121_000.0, 600, 10.0
    cols = west + cell / 2 + np.arange(size) * cell
    rows = north - cell / 2 - np.arange(size) * cell
    easting, northing = np.meshgrid(cols, rows)
    data = (600.0 + 0.02 * (easting - 1_020_000) - 0.03 * (northing - 4_110_000)).astype(np.float32)
    if nodata_block:
        data[:, :] = -9999.0
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=size,
        height=size,
        count=1,
        dtype="float32",
        crs=CRS.from_string(UTM_32N),
        transform=Affine(cell, 0, west, 0, -cell, north),
        nodata=-9999.0,
    ) as dataset:
        dataset.write(data, 1)


def test_the_grid_is_aligned_and_has_one_extra_ring() -> None:
    grid = zone_grid(ZONE)
    assert grid.node(0, 0) == (491370.0, 4101820.0)
    assert grid.node(grid.height - 1, grid.width - 1) == (491600.0, 4101580.0)
    assert (grid.width, grid.height) == (24, 25)


def test_adjacent_zones_share_the_nodes_on_their_common_edge() -> None:
    west = zone_grid(UtmBounds(490930, 4101600, 491380, 4101760), margin_nodes=0)
    east = zone_grid(ZONE, margin_nodes=0)
    west_edge = {west.node(r, west.width - 1) for r in range(west.height)}
    east_edge = {east.node(r, 0) for r in range(east.height)}
    assert west_edge <= east_edge  # stessi punti esatti sul confine Est = 491380


def test_unaligned_bounds_are_widened_to_the_grid() -> None:
    grid = zone_grid(UtmBounds(491381.5, 4101591, 491589, 4101809), margin_nodes=0)
    assert grid.node(0, 0) == (491380.0, 4101810.0)
    assert grid.node(grid.height - 1, grid.width - 1) == (491590.0, 4101590.0)


def test_the_transform_points_at_pixel_corners() -> None:
    grid = NodeGrid(west=100.0, north=200.0, width=2, height=2, cell=10.0)
    assert grid.transform @ (0, 0) == (95.0, 205.0)
    assert grid.transform @ (0.5, 0.5) == (100.0, 200.0)


def test_an_inclined_plane_is_reprojected_exactly(tmp_path: Path) -> None:
    # L'interpolazione bilineare di una funzione lineare è esatta: ogni nodo della griglia in
    # UTM 33N deve avere la quota del piano nel punto corrispondente in UTM 32N.
    source = tmp_path / "dem.tif"
    write_synthetic_dem(source)
    grid = zone_grid(ZONE)
    elevations = sample_dem([source], grid)
    for row in range(0, grid.height, 6):
        for col in range(0, grid.width, 5):
            x, y = transform_point(UTM_33N, UTM_32N, *grid.node(row, col))
            assert elevations[row, col] == pytest.approx(plane(x, y), abs=1e-3)


def test_the_dem_is_read_directly_from_the_zip(tmp_path: Path) -> None:
    tif = tmp_path / "tile.tif"
    write_synthetic_dem(tif)
    archive = tmp_path / "tile.zip"
    with zipfile.ZipFile(archive, "w") as zipped:
        zipped.write(tif, "tile/tile.tif")
        zipped.writestr("tile/notes.pdf", b"%PDF")
    assert dataset_uri(archive) == f"zip://{archive}!tile/tile.tif"
    grid = zone_grid(ZONE)
    np.testing.assert_array_equal(sample_dem([archive], grid), sample_dem([tif], grid))


def test_a_zip_without_geotiff_is_rejected(tmp_path: Path) -> None:
    archive = tmp_path / "empty.zip"
    with zipfile.ZipFile(archive, "w") as zipped:
        zipped.writestr("readme.txt", "no raster here")
    with pytest.raises(RasterError, match="No GeoTIFF"):
        dataset_uri(archive)


def test_holes_in_the_dem_are_reported(tmp_path: Path) -> None:
    source = tmp_path / "dem.tif"
    write_synthetic_dem(source, nodata_block=True)
    with pytest.raises(RasterError, match="without elevation"):
        sample_dem([source], zone_grid(ZONE))


def test_the_working_raster_round_trips_and_is_deterministic(tmp_path: Path) -> None:
    source = tmp_path / "dem.tif"
    write_synthetic_dem(source)
    grid = zone_grid(ZONE)
    elevations = sample_dem([source], grid)
    first, second = tmp_path / "a" / "zone.tif", tmp_path / "b" / "zone.tif"
    write_raster(first, elevations, grid)
    write_raster(second, elevations, grid)
    assert first.read_bytes() == second.read_bytes()
    read_back, read_grid = read_raster(first)
    assert read_grid == grid
    np.testing.assert_array_equal(read_back, elevations)
