"""Esporta il monumento della scena aperta in GLB, con le impostazioni del progetto (M4.4.3).

    blender -b assets-src/monuments/<assetId>.blend -P blender/scripts/export_monument.py

Prima verifica la scena (`check_scene.py`): con errori non esporta ed esce con codice 1. Poi
scrive `assets-src/exports/<assetId>.glb`, il GLB "grezzo" che `npm run assets:build`
valida, ottimizza e pubblica in `public/models/` (docs/asset-pipeline.md).

Le impostazioni sono fissate qui, non scelte a mano nella finestra di export: ogni monumento
esce allo stesso modo e un'opzione dimenticata non diventa un difetto nel sito.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy
from check_scene import REPO_ROOT, run_checks

EXPORTS_DIR = REPO_ROOT / "assets-src" / "exports"


def export_path() -> Path:
    return EXPORTS_DIR / f"{Path(bpy.data.filepath).stem}.glb"


def export() -> Path:
    target = export_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(target),
        export_format="GLB",
        # Blender lavora con Z in alto, glTF e Three.js con Y in alto: l'esportatore converte.
        export_yup=True,
        # I modificatori (array, specchio, smussature) diventano geometria vera.
        export_apply=True,
        use_visible=True,
        export_texcoords=True,
        export_normals=True,
        # Le tangenti servono alle normal map: senza, il motore le ricostruisce in modo meno
        # preciso (avviso MESH_PRIMITIVE_GENERATED_TANGENT_SPACE del validatore).
        export_tangents=True,
        export_materials="EXPORT",
        # PNG resta PNG: `assets:build` lo converte in KTX2. Le immagini JPEG vanno risalvate
        # in PNG (lo segnala check_scene).
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_animations=False,
        # La compressione la fa `assets:build` con meshopt (ADR-0014), non Draco.
        export_draco_mesh_compression_enable=False,
    )
    return target


if __name__ == "__main__":
    if not run_checks():
        print("✗ Not exported: fix the errors above and run the script again.")
        if bpy.app.background:
            sys.exit(1)
    else:
        print(f"✓ Exported {export().relative_to(REPO_ROOT)}; next: npm run assets:build")
