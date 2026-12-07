"""Regole di modellazione degli script Blender (blender/scripts/monument_rules.py, M4.4.3).

Il modulo non dipende da Blender: pytest lo trova grazie a `pythonpath` in pyproject.toml.
"""

import json
from dataclasses import replace
from pathlib import Path

import pytest
from monument_rules import (
    ImageFacts,
    Limits,
    ObjectFacts,
    Problem,
    SceneFacts,
    check_scene,
    format_report,
    has_errors,
    load_limits,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
LIMITS = Limits(
    max_triangles=60_000,
    max_materials=8,
    max_color_texture_size=2048,
    max_data_texture_size=1024,
)
# Una facciata di 20 m centrata sull'origine, con la chiesa che si estende dietro (+Y) per 40 m
# e la base a quota zero: rispetta tutte le convenzioni.
FACADE = ObjectFacts(
    name="facade",
    kind="MESH",
    rotation=(0.0, 0.0, 0.0),
    scale=(1.0, 1.0, 1.0),
    materials=("stone-limestone",),
    triangles=12_000,
    bounds_min=(-10.0, -1.0, -0.5),
    bounds_max=(10.0, 40.0, 25.0),
)
BASE_COLOR = ImageFacts(
    name="limestone.png",
    width=1024,
    height=1024,
    file_format="PNG",
    colorspace="sRGB",
    use="color",
)
NORMAL = replace(BASE_COLOR, name="limestone-normal.png", colorspace="Non-Color", use="data")
SCENE = SceneFacts(
    file_stem="san-sebastiano",
    unit_system="METRIC",
    scale_length=1.0,
    objects=(FACADE,),
    images=(BASE_COLOR, NORMAL),
)


def messages(problems: list[Problem], severity: str) -> list[str]:
    return [problem.message for problem in problems if problem.severity == severity]


def test_a_scene_that_follows_the_conventions_has_no_problems() -> None:
    problems = check_scene(SCENE, LIMITS)
    assert problems == []
    assert format_report(problems) == "✓ The scene follows the modelling conventions."


def test_limits_come_from_budgets_json_like_assets_build() -> None:
    models = json.loads((REPO_ROOT / "budgets.json").read_text(encoding="utf-8"))["models"]
    assert load_limits(REPO_ROOT / "budgets.json") == Limits(
        max_triangles=models["maxModelTriangles"],
        max_materials=models["maxMaterials"],
        max_color_texture_size=models["maxColorTextureSize"],
        max_data_texture_size=models["maxDataTextureSize"],
    )


def test_the_file_name_must_be_the_asset_id() -> None:
    problems = check_scene(replace(SCENE, file_stem="San Sebastiano v2"), LIMITS)
    assert has_errors(problems)
    assert "kebab-case" in messages(problems, "error")[0]


@pytest.mark.parametrize(("system", "scale"), [("IMPERIAL", 1.0), ("METRIC", 0.01), ("NONE", 1.0)])
def test_units_must_be_metres(system: str, scale: float) -> None:
    problems = check_scene(replace(SCENE, unit_system=system, scale_length=scale), LIMITS)
    assert len(messages(problems, "error")) == 1
    assert "Metric" in messages(problems, "error")[0]


@pytest.mark.parametrize(
    "transform",
    [{"scale": (2.0, 2.0, 2.0)}, {"rotation": (1.5708, 0.0, 0.0)}, {"scale": (1.0, 1.0, -1.0)}],
)
def test_rotation_and_scale_must_be_applied(transform: dict[str, tuple[float, ...]]) -> None:
    scene = replace(SCENE, objects=(replace(FACADE, **transform),))  # type: ignore[arg-type]
    errors = messages(check_scene(scene, LIMITS), "error")
    assert errors == [
        '"facade": apply rotation and scale (Ctrl+A → Rotation & Scale), hidden transforms '
        "distort normals and measurements"
    ]


def test_names_and_materials_outside_the_conventions_are_warnings() -> None:
    odd = replace(FACADE, name="Cube.001", materials=("Material.002",))
    bare = replace(FACADE, name="bell-tower-lod1", materials=())
    problems = check_scene(replace(SCENE, objects=(odd, bare)), LIMITS)
    assert not has_errors(problems)
    assert messages(problems, "warning") == [
        '"Cube.001": name parts in kebab-case (facade, bell-tower-lod1)',
        '"Cube.001": material "Material.002" is not in the shared library '
        "(docs/asset-pipeline.md#nomi)",
        '"bell-tower-lod1": no material, it will look plain grey',
    ]


def test_cameras_and_lights_are_reported_as_not_exported() -> None:
    camera = replace(FACADE, name="Camera", kind="CAMERA", materials=())
    problems = check_scene(replace(SCENE, objects=(FACADE, camera)), LIMITS)
    assert messages(problems, "warning") == ['"Camera": cameras are not exported']


def test_a_scene_without_meshes_cannot_be_exported() -> None:
    empty = replace(FACADE, name="origin", kind="EMPTY")
    assert messages(check_scene(replace(SCENE, objects=(empty,)), LIMITS), "error") == [
        "the scene has no mesh to export"
    ]


def test_at_most_one_metre_below_ground() -> None:
    deep = replace(FACADE, bounds_min=(-10.0, -1.0, -3.0))
    errors = messages(check_scene(replace(SCENE, objects=(deep,)), LIMITS), "error")
    assert errors == ["the model goes 3.00 m below the origin: keep at most 1 m under ground"]


def test_a_floating_or_misplaced_model_gets_origin_warnings() -> None:
    # Il modello parte 2 m sopra l'origine, tutto a destra di essa e quasi tutto davanti (-Y).
    misplaced = replace(FACADE, bounds_min=(5.0, -30.0, 2.0), bounds_max=(25.0, 2.0, 27.0))
    warnings = messages(check_scene(replace(SCENE, objects=(misplaced,)), LIMITS), "warning")
    assert warnings == [
        "the model starts 2.00 m above the origin: put the origin at the ground level of the "
        "main entrance",
        "the origin is not in front of the facade: centre it on X",
        "most of the model is in front of the origin: the main facade should face -Y "
        "(front view, numpad 1)",
    ]


def test_triangle_and_material_budgets() -> None:
    parts = tuple(
        replace(FACADE, name=f"part-{index}", materials=(f"stone-{index}",)) for index in range(9)
    )
    errors = messages(check_scene(replace(SCENE, objects=parts), LIMITS), "error")
    assert errors == [
        "9 materials > 8: share them",
        "108000 triangles > 60000: simplify the model",
    ]


def test_images_must_be_png_power_of_two_within_budget_and_in_the_right_colour_space() -> None:
    images = (
        replace(BASE_COLOR, file_format="JPEG"),
        replace(BASE_COLOR, name="wide.png", width=1000, height=512),
        replace(NORMAL, width=2048, height=2048),
        replace(NORMAL, name="normal-srgb.png", colorspace="sRGB"),
    )
    errors = messages(check_scene(replace(SCENE, images=images), LIMITS), "error")
    assert errors == [
        'image "limestone.png": JPEG, save it as PNG',
        'image "wide.png": 1000x512, sides must be powers of 2',
        'image "limestone-normal.png": 2048x2048 > 1024x1024 for a data texture',
        'image "normal-srgb.png": colour space sRGB, a data texture needs Non-Color',
    ]


def test_the_report_lists_errors_before_warnings() -> None:
    report = format_report([Problem("warning", "w"), Problem("error", "e")])
    assert report == "✗ e\n⚠ w"
