"""Verifica la scena di Blender aperta, senza esportare (M4.4.3).

    blender -b assets-src/monuments/<assetId>.blend -P blender/scripts/check_scene.py

Stampa errori e avvisi secondo le convenzioni di docs/asset-pipeline.md ed esce con codice 1 se
ci sono errori. Da qui si raccolgono solo i dati della scena (`collect_facts`): le regole stanno
in `monument_rules.py`, testate senza Blender. Si può lanciare anche dall'interfaccia
(Scripting → Run Script) mentre si modella.
"""

import sys
from collections.abc import Sequence
from pathlib import Path

# Blender non aggiunge la cartella dello script al percorso di import: serve per trovare
# `monument_rules`.
sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy
from mathutils import Vector
from monument_rules import (
    ImageFacts,
    ObjectFacts,
    SceneFacts,
    TextureUse,
    Vector3,
    check_scene,
    format_report,
    has_errors,
    load_limits,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
# Gli ingressi del Principled BSDF che ricevono un colore; tutti gli altri (rugosità,
# metallicità, normal map attraverso il nodo Normal Map…) ricevono dati.
COLOR_INPUTS = frozenset({"Base Color", "Emission Color", "Emission"})


def _vector3(values: Sequence[float]) -> Vector3:
    return (float(values[0]), float(values[1]), float(values[2]))


def _object_facts(obj: bpy.types.Object, depsgraph: bpy.types.Depsgraph) -> ObjectFacts:
    materials = tuple(slot.material.name for slot in obj.material_slots if slot.material)
    triangles = 0
    corners: list[Vector] = []
    if obj.type == "MESH":
        # L'oggetto "valutato" ha i modificatori applicati, come lo vedrà l'esportatore.
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        triangles = len(mesh.loop_triangles)
        evaluated.to_mesh_clear()
        corners = [evaluated.matrix_world @ Vector(corner) for corner in evaluated.bound_box]
    if not corners:
        corners = [obj.matrix_world.translation.copy()]
    return ObjectFacts(
        name=obj.name,
        kind=obj.type,
        rotation=_vector3(obj.rotation_euler),
        scale=_vector3(obj.scale),
        materials=materials,
        triangles=triangles,
        bounds_min=_vector3(tuple(min(c[axis] for c in corners) for axis in range(3))),
        bounds_max=_vector3(tuple(max(c[axis] for c in corners) for axis in range(3))),
    )


def _image_use(node: bpy.types.Node) -> TextureUse:
    linked = {link.to_socket.name for output in node.outputs for link in output.links}
    return "color" if linked & COLOR_INPUTS else "data"


def _image_facts(objects: list[bpy.types.Object]) -> tuple[ImageFacts, ...]:
    """Le immagini usate dai materiali degli oggetti esportati, una volta ciascuna."""
    images: dict[str, ImageFacts] = {}
    for obj in objects:
        for slot in obj.material_slots:
            material = slot.material
            if material is None or not material.use_nodes:
                continue
            for node in material.node_tree.nodes:
                if node.type != "TEX_IMAGE" or node.image is None:
                    continue
                image = node.image
                width, height = image.size
                images.setdefault(
                    image.name,
                    ImageFacts(
                        name=image.name,
                        width=int(width),
                        height=int(height),
                        file_format=image.file_format,
                        colorspace=image.colorspace_settings.name,
                        use=_image_use(node),
                    ),
                )
    return tuple(images.values())


def collect_facts() -> SceneFacts:
    """I dati della scena aperta che servono alle regole."""
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    # Solo ciò che l'esportatore includerà: gli oggetti visibili.
    objects = [obj for obj in scene.objects if obj.visible_get()]
    return SceneFacts(
        file_stem=Path(bpy.data.filepath).stem,
        unit_system=scene.unit_settings.system,
        scale_length=float(scene.unit_settings.scale_length),
        objects=tuple(_object_facts(obj, depsgraph) for obj in objects),
        images=_image_facts([obj for obj in objects if obj.type == "MESH"]),
    )


def run_checks() -> bool:
    """Stampa il report; restituisce `True` se la scena si può esportare."""
    problems = check_scene(collect_facts(), load_limits(REPO_ROOT / "budgets.json"))
    print(format_report(problems))
    return not has_errors(problems)


if __name__ == "__main__":
    ok = run_checks()
    if bpy.app.background and not ok:
        sys.exit(1)
