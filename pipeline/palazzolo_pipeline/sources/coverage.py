"""Verifica che le fonti scaricate coprano l'area di interesse, prima di scaricarle.

I riquadri del DEM sono in un altro sistema (TINITALY: UTM fuso 32N), dove il rettangolo
dell'area di interesse non è più un rettangolo allineato agli assi. Invece di confrontare
geometrie si controlla una griglia di punti dell'area: con passi di poche decine di metri,
un buco abbastanza grande da contare non può sfuggire.
"""

from __future__ import annotations

from palazzolo_pipeline.config import SourceConfig
from palazzolo_pipeline.geo import UTM_33N, transform_point
from palazzolo_pipeline.world import UtmBounds

GRID_STEPS = 20


def uncovered_points(
    aoi: UtmBounds, sources: tuple[SourceConfig, ...]
) -> list[tuple[float, float]]:
    """Punti dell'area (UTM 33N) che nessuna fonte copre; lista vuota se è tutto coperto."""
    missing: list[tuple[float, float]] = []
    for i in range(GRID_STEPS + 1):
        for j in range(GRID_STEPS + 1):
            easting = aoi.min_easting + (aoi.max_easting - aoi.min_easting) * i / GRID_STEPS
            northing = aoi.min_northing + (aoi.max_northing - aoi.min_northing) * j / GRID_STEPS
            if not any(_covers(source, easting, northing) for source in sources):
                missing.append((easting, northing))
    return missing


def _covers(source: SourceConfig, easting: float, northing: float) -> bool:
    x, y = transform_point(UTM_33N, source.crs, easting, northing)
    min_x, min_y, max_x, max_y = source.bounds
    return min_x <= x <= max_x and min_y <= y <= max_y
