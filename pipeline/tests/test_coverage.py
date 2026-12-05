"""Copertura dell'area di interesse da parte delle fonti configurate (M2.2.2)."""

from __future__ import annotations

from dataclasses import replace

from palazzolo_pipeline.cli import DEFAULT_CONFIG, DEFAULT_WORLD
from palazzolo_pipeline.config import load_config
from palazzolo_pipeline.sources.coverage import uncovered_points
from palazzolo_pipeline.world import UtmBounds, load_world


def test_the_configured_dem_covers_the_whole_area_of_interest() -> None:
    config = load_config(DEFAULT_CONFIG)
    world = load_world(DEFAULT_WORLD)
    assert uncovered_points(world.aoi, config.sources) == []


def test_a_tile_that_misses_part_of_the_area_is_detected() -> None:
    (tile,) = load_config(DEFAULT_CONFIG).sources
    aoi = load_world(DEFAULT_WORLD).aoi
    # Il riquadro accorciato a Est finisce dentro l'area: i punti più a Est restano scoperti.
    shrunk = replace(tile, bounds=(tile.bounds[0], tile.bounds[1], 1_025_000.0, tile.bounds[3]))
    missing = uncovered_points(aoi, (shrunk,))
    assert missing
    assert all(easting > aoi.min_easting for easting, _ in missing)


def test_an_area_beyond_the_tile_is_reported() -> None:
    config = load_config(DEFAULT_CONFIG)
    far = UtmBounds(600_000, 4_101_000, 601_000, 4_102_000)
    assert len(uncovered_points(far, config.sources)) == 21 * 21
