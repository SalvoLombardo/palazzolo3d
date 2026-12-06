"""Test della lettura dei luoghi: gli edifici OSM sostituiti dai monumenti (M4.3)."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from palazzolo_pipeline.places import PLACES_DIR, PlacesError, monument_buildings


def _copy_place(places: Path, slug: str, change: dict[str, object] | None = None) -> None:
    """Copia un luogo vero sotto `places`, con qualche campo cambiato."""
    raw = json.loads((PLACES_DIR / slug / "place.json").read_text(encoding="utf-8"))
    raw.update(change or {})
    (places / slug).mkdir(parents=True)
    (places / slug / "place.json").write_text(json.dumps(raw), encoding="utf-8")


def test_the_real_places_replace_the_two_churches() -> None:
    assert monument_buildings() == {
        "way/1060285144": "san-sebastiano",
        "way/302410132": "san-paolo",
    }


def test_no_places_means_no_monuments(tmp_path: Path) -> None:
    assert monument_buildings(tmp_path) == {}
    assert monument_buildings(tmp_path / "missing") == {}


def test_a_place_without_monument_replaces_nothing(tmp_path: Path) -> None:
    _copy_place(tmp_path, "corso-vittorio-emanuele")
    assert monument_buildings(tmp_path) == {}


def test_a_place_against_the_schema_is_reported_with_its_path(tmp_path: Path) -> None:
    _copy_place(tmp_path, "san-paolo", {"order": 0})
    with pytest.raises(PlacesError, match=r"san-paolo/place.json does not match .*order"):
        monument_buildings(tmp_path)


def test_unreadable_json_is_reported(tmp_path: Path) -> None:
    (tmp_path / "rotto").mkdir()
    (tmp_path / "rotto" / "place.json").write_text("{", encoding="utf-8")
    with pytest.raises(PlacesError, match="cannot read"):
        monument_buildings(tmp_path)


def test_one_building_cannot_be_the_monument_of_two_places(tmp_path: Path) -> None:
    shutil.copytree(PLACES_DIR / "san-sebastiano", tmp_path / "san-sebastiano")
    raw = json.loads((PLACES_DIR / "san-paolo" / "place.json").read_text(encoding="utf-8"))
    raw["monument"]["osm"] = "way/1060285144"
    (tmp_path / "san-paolo").mkdir()
    (tmp_path / "san-paolo" / "place.json").write_text(json.dumps(raw), encoding="utf-8")
    with pytest.raises(PlacesError, match="monument of both san-paolo and san-sebastiano"):
        monument_buildings(tmp_path)
