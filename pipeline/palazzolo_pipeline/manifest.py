"""Manifest del mondo `public/world/manifest.json` (M2.3.3, ADR-0011).

Il manifest dice al motore quali zone esistono, dove stanno (scatola in coordinate di scena)
e quali file caricare, con impronta SHA-256 e peso. Lo genera `build` insieme ai GLB e lo
controlla `validate`.

Come per `world.json` (ADR-0004), i controlli sono su due livelli:

1. **forma**: il JSON Schema `schemas/world-manifest.schema.json`, esportato dallo schema
   Zod `src/content/schema/worldManifest.ts`;
2. **regole tra più campi** (identificativi unici, min <= max): ripetute qui e in
   `worldManifestRuleViolations` (TS), con gli stessi casi di test
   (`tests/fixtures/world-manifest-rule-cases.json`).

A questi `validate` aggiunge i controlli che solo la pipeline può fare: i file elencati
esistono e hanno l'impronta dichiarata, l'origine coincide con quella di `world.json`.
"""

from __future__ import annotations

import hashlib
import json
import math
from collections.abc import Mapping
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Any, cast

import numpy as np
import numpy.typing as npt
from jsonschema import Draft202012Validator

from palazzolo_pipeline import __version__
from palazzolo_pipeline.terrain.mesh import TerrainMesh
from palazzolo_pipeline.world import REPO_ROOT, World

MANIFEST_SCHEMA_PATH = REPO_ROOT / "schemas" / "world-manifest.schema.json"
MANIFEST_NAME = "manifest.json"
#: Versione del formato del manifest: cambia solo se il motore deve leggerlo diversamente.
FORMAT_VERSION = 1

type Manifest = dict[str, Any]


class ManifestError(ValueError):
    """Il manifest non è valido o non corrisponde ai file. Il messaggio dice cosa correggere."""


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def scene_box(*positions: npt.NDArray[np.floating]) -> dict[str, list[float]]:
    """Scatola che contiene tutti i vertici dati, arrotondata al centimetro verso l'esterno.

    Arrotondare verso l'esterno la mantiene una scatola che contiene davvero le mesh; il
    centimetro basta per lo streaming e tiene il JSON leggibile.
    """
    points = np.concatenate(positions)
    low = points.min(axis=0)
    high = points.max(axis=0)
    return {
        "min": [math.floor(float(v) * 100) / 100 for v in low],
        "max": [math.ceil(float(v) * 100) / 100 for v in high],
    }


def layer_entry(file: str, data: bytes, triangles: int) -> dict[str, Any]:
    """Voce di un layer: file relativo al manifest, impronta, peso, triangoli."""
    return {"file": file, "sha256": sha256_hex(data), "bytes": len(data), "triangles": triangles}


@dataclass(frozen=True, slots=True)
class PublishedLayer:
    """Un layer della zona già scritto: file (relativo al manifest), contenuto, triangoli e
    le posizioni che la GPU disegnerà (per la scatola della zona)."""

    file: str
    data: bytes
    triangles: int
    positions: npt.NDArray[np.floating]


def zone_entry(
    zone_id: str,
    mesh: TerrainMesh,
    file: str,
    data: bytes,
    extra_layers: Mapping[str, PublishedLayer] | None = None,
) -> dict[str, Any]:
    """Voce del manifest per una zona: terreno (gonne comprese) e altri layer (edifici,
    strade), nell'ordine dato. La scatola della zona contiene tutti i layer: lo streaming
    (M2.5) misura la distanza fino a lì.
    """
    layers = {"terrain": layer_entry(file, data, len(mesh.triangles))}
    boxes: list[npt.NDArray[np.floating]] = [mesh.positions]
    for name, layer in (extra_layers or {}).items():
        layers[name] = layer_entry(layer.file, layer.data, layer.triangles)
        boxes.append(layer.positions)
    return {"id": zone_id, "bounds": scene_box(*boxes), "layers": layers}


def build_manifest(
    world: World, zones: list[dict[str, Any]], sources: list[dict[str, str]]
) -> Manifest:
    """Manifest completo; le zone nell'ordine di `world.json`, per avere sempre gli stessi byte."""
    order = {zone.id: index for index, zone in enumerate(world.zones)}
    return {
        "formatVersion": FORMAT_VERSION,
        "pipelineVersion": __version__,
        "crs": "EPSG:32633",
        "origin": {
            "easting": world.origin.easting,
            "northing": world.origin.northing,
            "elevation": world.origin.elevation,
        },
        "zones": sorted(zones, key=lambda zone: order[zone["id"]]),
        "sources": sources,
    }


@cache
def _validator() -> Draft202012Validator:
    schema = json.loads(MANIFEST_SCHEMA_PATH.read_text(encoding="utf-8"))
    return Draft202012Validator(schema)


def rule_violations(manifest: Manifest) -> list[str]:
    """Regole tra più campi (stessi messaggi di `worldManifestRuleViolations`)."""
    problems: list[str] = []
    seen: set[str] = set()
    for index, zone in enumerate(manifest["zones"]):
        if zone["id"] in seen:
            problems.append(f'zones[{index}]: duplicate id "{zone["id"]}"')
        seen.add(zone["id"])
        low, high = zone["bounds"]["min"], zone["bounds"]["max"]
        if any(a > b for a, b in zip(low, high, strict=True)):
            problems.append(f'zones[{index}] "{zone["id"]}": bounds min must not exceed max')
    seen_sources: set[str] = set()
    for index, source in enumerate(manifest["sources"]):
        if source["id"] in seen_sources:
            problems.append(f'sources[{index}]: duplicate id "{source["id"]}"')
        seen_sources.add(source["id"])
    return problems


def parse_manifest(raw: object) -> Manifest:
    """Controlla forma e regole; restituisce il manifest o solleva `ManifestError`."""
    errors = sorted(_validator().iter_errors(raw), key=lambda error: list(error.path))
    if errors:
        details = "; ".join(
            f"{'.'.join(str(p) for p in error.path) or '(root)'}: {error.message}"
            for error in errors
        )
        raise ManifestError(f"The manifest does not match {MANIFEST_SCHEMA_PATH.name}: {details}")
    manifest = cast(Manifest, raw)  # lo schema ha appena garantito che è un oggetto
    problems = rule_violations(manifest)
    if problems:
        raise ManifestError(f"The manifest is inconsistent: {'; '.join(problems)}")
    return manifest


def write_manifest(path: Path, manifest: Manifest) -> None:
    """Scrive il manifest dopo averlo convalidato: un manifest invalido non arriva mai su disco."""
    parse_manifest(manifest)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def load_manifest(path: Path) -> Manifest:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise ManifestError(f"Manifest not found: {path} (run `build` first)") from error
    except json.JSONDecodeError as error:
        raise ManifestError(f"Invalid JSON in {path}: {error}") from error
    return parse_manifest(raw)


def output_problems(manifest: Manifest, world: World, output_dir: Path) -> list[str]:
    """Controlli che richiedono i file e `world.json`: vuoto se tutto torna."""
    problems: list[str] = []
    origin = world.origin
    expected_origin = {
        "easting": origin.easting,
        "northing": origin.northing,
        "elevation": origin.elevation,
    }
    if manifest["origin"] != expected_origin:
        problems.append("origin differs from content/world.json: rebuild the world")

    world_ids = {zone.id for zone in world.zones}
    referenced: set[Path] = set()
    for zone in manifest["zones"]:
        if zone["id"] not in world_ids:
            problems.append(f'zone "{zone["id"]}" is not in content/world.json')
        for layer, entry in zone["layers"].items():
            path = output_dir / entry["file"]
            referenced.add(path.resolve())
            where = f'zone "{zone["id"]}" {layer} ({entry["file"]})'
            if not path.is_file():
                problems.append(f"{where}: file missing")
                continue
            data = path.read_bytes()
            if len(data) != entry["bytes"] or sha256_hex(data) != entry["sha256"]:
                problems.append(f"{where}: content differs from the manifest")

    # Un GLB non elencato è un residuo (zona rinominata o rimossa): verrebbe pubblicato senza
    # che nessuno lo usi.
    for path in sorted(output_dir.rglob("*.glb")):
        if path.resolve() not in referenced:
            problems.append(f"{path.relative_to(output_dir)}: not referenced by the manifest")
    return problems
