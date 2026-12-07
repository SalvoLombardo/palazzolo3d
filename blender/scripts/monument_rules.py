"""Regole di modellazione dei monumenti, senza Blender (M4.4.3).

Le convenzioni di docs/asset-pipeline.md ("Convenzioni di modellazione in Blender") tradotte in
controlli su dati semplici: `check_scene.py` raccoglie questi dati da Blender (`bpy`) e
`export_monument.py` rifiuta di esportare se ci sono errori. Separare le regole da `bpy` le
rende testabili con pytest senza installare Blender (pipeline/tests/test_blender_rules.py).

I controlli anticipano quelli di `npm run assets:build` (texture, materiali, triangoli, con gli
stessi limiti di budgets.json) e ne aggiungono altri che solo Blender può vedere: unità,
trasformazioni non applicate, posizione dell'origine, spazio colore delle immagini.

Il modulo usa solo la libreria standard ed è compatibile con Python 3.11, la versione inclusa
in Blender (non quella della pipeline).
"""

import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

Vector3 = tuple[float, float, float]
TextureUse = Literal["color", "data"]
Severity = Literal["error", "warning"]

# Stesso formato degli `assetId` dei contenuti e dei file in public/models/.
ASSET_ID = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
# Nomi degli oggetti: kebab-case, con il suffisso del livello di dettaglio facoltativo.
OBJECT_NAME = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*(?:-lod[0-9])?$")

# Libreria condivisa dei materiali (docs/asset-pipeline.md#nomi): il motore potrà riconoscerli
# e sostituirli con istanze condivise.
MATERIAL_LIBRARY = frozenset(
    {
        "stone-limestone",
        "stone-limestone-dark",
        "plaster-warm",
        "roof-coppi",
        "wood-door",
        "iron-wrought",
        "glass-window",
    }
)

# Parte del modello ammessa sotto il suolo: copre i dislivelli del terreno senza sprecare
# triangoli invisibili.
MAX_BELOW_GROUND_M = 1.0
# Tolleranze: 5 cm per la quota della base, un milionesimo per le trasformazioni.
GROUND_TOLERANCE_M = 0.05
TRANSFORM_TOLERANCE = 1e-6


@dataclass(frozen=True, slots=True)
class ObjectFacts:
    """Un oggetto della scena, con il riquadro in coordinate del mondo di Blender (Z in alto)."""

    name: str
    kind: str  # tipo di Blender: "MESH", "EMPTY", "CAMERA", "LIGHT"…
    rotation: Vector3  # angoli di Eulero in radianti
    scale: Vector3
    materials: tuple[str, ...]
    triangles: int
    bounds_min: Vector3
    bounds_max: Vector3


@dataclass(frozen=True, slots=True)
class ImageFacts:
    name: str
    width: int
    height: int
    file_format: str  # "PNG", "JPEG"…
    colorspace: str  # "sRGB", "Non-Color"…
    use: TextureUse


@dataclass(frozen=True, slots=True)
class SceneFacts:
    file_stem: str
    unit_system: str  # "METRIC", "IMPERIAL", "NONE"
    scale_length: float
    objects: tuple[ObjectFacts, ...]
    images: tuple[ImageFacts, ...]


@dataclass(frozen=True, slots=True)
class Limits:
    """I limiti della sezione `models` di budgets.json (docs/performance.md)."""

    max_triangles: int
    max_materials: int
    max_color_texture_size: int
    max_data_texture_size: int


@dataclass(frozen=True, slots=True)
class Problem:
    severity: Severity
    message: str


def load_limits(budgets_path: Path) -> Limits:
    """Legge i limiti da budgets.json: una sola fonte per Blender, assets:build e la CI."""
    models = json.loads(budgets_path.read_text(encoding="utf-8"))["models"]
    return Limits(
        max_triangles=int(models["maxModelTriangles"]),
        max_materials=int(models["maxMaterials"]),
        max_color_texture_size=int(models["maxColorTextureSize"]),
        max_data_texture_size=int(models["maxDataTextureSize"]),
    )


def _is_power_of_two(value: int) -> bool:
    return value > 0 and value & (value - 1) == 0


def _check_units(facts: SceneFacts) -> list[Problem]:
    if facts.unit_system == "METRIC" and math.isclose(facts.scale_length, 1.0):
        return []
    return [
        Problem(
            "error",
            f"units are {facts.unit_system} with unit scale {facts.scale_length}: use Metric "
            "with Unit Scale 1.0 (Scene Properties → Units), glTF works in metres",
        )
    ]


def _check_object(obj: ObjectFacts) -> list[Problem]:
    problems: list[Problem] = []
    if obj.kind in {"CAMERA", "LIGHT"}:
        return [Problem("warning", f'"{obj.name}": {obj.kind.lower()}s are not exported')]
    if obj.kind != "MESH":
        return []
    if not OBJECT_NAME.match(obj.name):
        problems.append(
            Problem("warning", f'"{obj.name}": name parts in kebab-case (facade, bell-tower-lod1)')
        )
    rotated = any(abs(angle) > TRANSFORM_TOLERANCE for angle in obj.rotation)
    scaled = any(abs(factor - 1.0) > TRANSFORM_TOLERANCE for factor in obj.scale)
    if rotated or scaled:
        problems.append(
            Problem(
                "error",
                f'"{obj.name}": apply rotation and scale (Ctrl+A → Rotation & Scale), '
                "hidden transforms distort normals and measurements",
            )
        )
    if not obj.materials:
        problems.append(Problem("warning", f'"{obj.name}": no material, it will look plain grey'))
    for material in obj.materials:
        if material not in MATERIAL_LIBRARY:
            problems.append(
                Problem(
                    "warning",
                    f'"{obj.name}": material "{material}" is not in the shared library '
                    "(docs/asset-pipeline.md#nomi)",
                )
            )
    return problems


def _check_origin(meshes: list[ObjectFacts]) -> list[Problem]:
    """L'origine va al centro della base della facciata principale, a quota del sagrato."""
    low = [min(obj.bounds_min[axis] for obj in meshes) for axis in range(3)]
    high = [max(obj.bounds_max[axis] for obj in meshes) for axis in range(3)]
    problems: list[Problem] = []
    if low[2] < -MAX_BELOW_GROUND_M - GROUND_TOLERANCE_M:
        problems.append(
            Problem(
                "error",
                f"the model goes {-low[2]:.2f} m below the origin: keep at most "
                f"{MAX_BELOW_GROUND_M:.0f} m under ground",
            )
        )
    elif low[2] > GROUND_TOLERANCE_M:
        problems.append(
            Problem(
                "warning",
                f"the model starts {low[2]:.2f} m above the origin: put the origin at the "
                "ground level of the main entrance",
            )
        )
    if not low[0] <= 0.0 <= high[0]:
        problems.append(
            Problem("warning", "the origin is not in front of the facade: centre it on X")
        )
    # La facciata guarda verso -Y: il resto dell'edificio sta dietro, verso +Y.
    if high[1] < -low[1]:
        problems.append(
            Problem(
                "warning",
                "most of the model is in front of the origin: the main facade should face -Y "
                "(front view, numpad 1)",
            )
        )
    return problems


def _check_image(image: ImageFacts, limits: Limits) -> list[Problem]:
    problems: list[Problem] = []
    label = f'image "{image.name}"'
    if image.file_format != "PNG":
        problems.append(Problem("error", f"{label}: {image.file_format}, save it as PNG"))
    size = f"{image.width}x{image.height}"
    if not (_is_power_of_two(image.width) and _is_power_of_two(image.height)):
        problems.append(Problem("error", f"{label}: {size}, sides must be powers of 2"))
    limit = limits.max_color_texture_size if image.use == "color" else limits.max_data_texture_size
    if max(image.width, image.height) > limit:
        problems.append(
            Problem("error", f"{label}: {size} > {limit}x{limit} for a {image.use} texture")
        )
    expected = "sRGB" if image.use == "color" else "Non-Color"
    if image.colorspace != expected:
        problems.append(
            Problem(
                "error",
                f"{label}: colour space {image.colorspace}, a {image.use} texture needs {expected}",
            )
        )
    return problems


def check_scene(facts: SceneFacts, limits: Limits) -> list[Problem]:
    """Tutti i problemi della scena, errori e avvisi, nell'ordine in cui conviene leggerli."""
    problems: list[Problem] = []
    if not ASSET_ID.match(facts.file_stem):
        problems.append(
            Problem(
                "error",
                f'file "{facts.file_stem}.blend": name it after the assetId of the content, '
                "in kebab-case (san-sebastiano.blend)",
            )
        )
    problems += _check_units(facts)
    meshes = [obj for obj in facts.objects if obj.kind == "MESH"]
    if not meshes:
        return [*problems, Problem("error", "the scene has no mesh to export")]
    for obj in facts.objects:
        problems += _check_object(obj)
    problems += _check_origin(meshes)

    materials = {material for obj in meshes for material in obj.materials}
    if len(materials) > limits.max_materials:
        problems.append(
            Problem("error", f"{len(materials)} materials > {limits.max_materials}: share them")
        )
    triangles = sum(obj.triangles for obj in meshes)
    if triangles > limits.max_triangles:
        problems.append(
            Problem("error", f"{triangles} triangles > {limits.max_triangles}: simplify the model")
        )
    for image in facts.images:
        problems += _check_image(image, limits)
    return problems


def has_errors(problems: list[Problem]) -> bool:
    return any(problem.severity == "error" for problem in problems)


def format_report(problems: list[Problem]) -> str:
    """Il report per il terminale: prima gli errori, poi gli avvisi."""
    if not problems:
        return "✓ The scene follows the modelling conventions."
    ordered = sorted(problems, key=lambda problem: problem.severity != "error")
    lines = [f"{'✗' if p.severity == 'error' else '⚠'} {p.message}" for p in ordered]
    return "\n".join(lines)
