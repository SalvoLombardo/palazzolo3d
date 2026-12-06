"""Manifest del mondo (M2.3.3): schema esportato, regole condivise, coerenza con i file."""

from __future__ import annotations

import copy
import json
import shutil
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from palazzolo_pipeline.manifest import (
    ManifestError,
    load_manifest,
    output_problems,
    parse_manifest,
    scene_box,
)
from palazzolo_pipeline.world import REPO_ROOT, load_world

OUTPUT_DIR = REPO_ROOT / "public" / "world"
COMMITTED: dict[str, Any] = json.loads((OUTPUT_DIR / "manifest.json").read_text(encoding="utf-8"))
WORLD = load_world(REPO_ROOT / "content" / "world.json")
# Stessi casi di `src/content/schema/worldManifest.test.ts`.
RULE_CASES: dict[str, Any] = json.loads(
    (REPO_ROOT / "tests" / "fixtures" / "world-manifest-rule-cases.json").read_text("utf-8")
)


def test_the_committed_manifest_is_valid_and_matches_its_files() -> None:
    # Lo stesso controllo di `palazzolo-pipeline validate`, eseguito anche in CI: chi modifica
    # un GLB a mano o dimentica di rigenerare il manifest se ne accorge.
    manifest = load_manifest(OUTPUT_DIR / "manifest.json")
    assert output_problems(manifest, WORLD, OUTPUT_DIR) == []
    assert [zone["id"] for zone in manifest["zones"]] == [zone.id for zone in WORLD.zones]


@pytest.mark.parametrize("case", RULE_CASES["cases"], ids=lambda case: case["name"])
def test_cross_field_rules_match_the_shared_cases(case: dict[str, Any]) -> None:
    with pytest.raises(ManifestError, match="inconsistent") as error:
        parse_manifest({**COMMITTED, **case["override"]})
    assert case["error"] in str(error.value)


@pytest.mark.parametrize("case", RULE_CASES["valid"], ids=lambda case: case["name"])
def test_cross_field_rules_accept_the_shared_valid_cases(case: dict[str, Any]) -> None:
    parse_manifest({**COMMITTED, **case["override"]})


@pytest.mark.parametrize(
    "file",
    ["https://example.org/terrain.glb", "../models/piazza.glb", "/terrain/piazza.glb"],
)
def test_the_exported_schema_keeps_files_next_to_the_manifest(file: str) -> None:
    raw = copy.deepcopy(COMMITTED)
    raw["zones"][0]["layers"]["terrain"]["file"] = file
    with pytest.raises(ManifestError, match=r"does not match world-manifest\.schema\.json"):
        parse_manifest(raw)


def test_a_missing_manifest_points_to_build(tmp_path: Path) -> None:
    with pytest.raises(ManifestError, match="run `build` first"):
        load_manifest(tmp_path / "manifest.json")


def _copy_output(tmp_path: Path) -> Path:
    target = tmp_path / "world"
    shutil.copytree(OUTPUT_DIR, target)
    return target


def test_files_that_differ_from_the_manifest_are_reported(tmp_path: Path) -> None:
    output = _copy_output(tmp_path)
    (output / "terrain" / "piazza-del-popolo.glb").write_bytes(b"edited by hand")
    (output / "terrain" / "piazza-san-paolo.glb").unlink()
    (output / "terrain" / "old-zone.glb").write_bytes(b"leftover")
    problems = output_problems(load_manifest(output / "manifest.json"), WORLD, output)
    assert problems == [
        'zone "piazza-del-popolo" terrain (terrain/piazza-del-popolo.glb): '
        "content differs from the manifest",
        'zone "piazza-san-paolo" terrain (terrain/piazza-san-paolo.glb): file missing',
        "terrain/old-zone.glb: not referenced by the manifest",
    ]


def test_a_manifest_from_another_world_is_reported() -> None:
    manifest = copy.deepcopy(COMMITTED)
    manifest["origin"]["elevation"] = 600
    manifest["zones"][0]["id"] = "piazza-sparita"
    problems = output_problems(manifest, WORLD, OUTPUT_DIR)
    assert "origin differs from content/world.json: rebuild the world" in problems
    assert 'zone "piazza-sparita" is not in content/world.json' in problems


def test_the_zone_box_also_contains_the_buildings() -> None:
    terrain = np.array([[0, -2, 0], [100, 5, -100]], dtype=np.float32)
    buildings = np.array([[10, -3.5, -10], [20, 18.204, -20]], dtype=np.float32)
    box = scene_box(terrain, buildings)
    # La fondazione scende sotto il terreno, il tetto sale sopra: la scatola li segue,
    # arrotondata al centimetro verso l'esterno.
    assert box == {"min": [0.0, -3.5, -100.0], "max": [100.0, 18.21, 0.0]}
