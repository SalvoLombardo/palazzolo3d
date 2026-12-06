"""Dal raster di lavoro di una zona al suo GLB del terreno (M2.3.3).

Mette in fila i passi delle tappe precedenti (raster → TIN con gonne → GLB) e sceglie il
materiale: il motore lo usa così com'è, finché M2.4 non deciderà un aspetto più ricco.
"""

from __future__ import annotations

from pathlib import Path

from palazzolo_pipeline import __version__
from palazzolo_pipeline.geo import SceneOrigin
from palazzolo_pipeline.gltf import GltfMesh, PbrMaterial, encode_glb
from palazzolo_pipeline.terrain.mesh import TerrainMesh, build_terrain_mesh
from palazzolo_pipeline.terrain.raster import read_raster


def srgb_to_linear(value: int) -> float:
    """Da componente sRGB (0-255, quella dei selettori di colore) a valore lineare (0-1).

    glTF vuole i colori lineari; la curva sRGB comprime i toni scuri come fa l'occhio
    (glossario: "Spazio colore e tone mapping"). Arrotondato per avere sempre gli stessi byte.
    """
    c = value / 255
    linear = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return round(linear, 4)


#: Terra chiara (sRGB #968764): neutra, perché il colore vero del suolo arriverà da ortofoto o
#: texture solo più avanti. Niente metallo, superficie del tutto opaca (ruvida).
TERRAIN_MATERIAL = PbrMaterial(
    name="terrain",
    base_color=(srgb_to_linear(0x96), srgb_to_linear(0x87), srgb_to_linear(0x64), 1.0),
    metallic=0.0,
    roughness=1.0,
)


def terrain_glb(zone_id: str, mesh: TerrainMesh) -> bytes:
    """Il GLB del terreno di una zona.

    Nelle `extras` resta il confine tra superficie e gonne (i primi `surfaceTriangles`
    triangoli sono la superficie): GLTFLoader le copia in `userData`, e chi campiona la quota
    del terreno (M2.4.2) può ignorare le gonne.
    """
    return encode_glb(
        GltfMesh(
            name=f"terrain-{zone_id}",
            positions=mesh.positions,
            normals=mesh.normals,
            triangles=mesh.triangles,
            material=TERRAIN_MATERIAL,
            extras={
                "surfaceVertices": mesh.surface_vertices,
                "surfaceTriangles": mesh.surface_triangles,
            },
        ),
        generator=f"palazzolo-pipeline {__version__}",
    )


def build_zone_terrain(
    raster: Path, zone_id: str, origin: SceneOrigin
) -> tuple[TerrainMesh, bytes]:
    """Legge il raster di lavoro e restituisce mesh e contenuto del GLB."""
    elevations, grid = read_raster(raster)
    mesh = build_terrain_mesh(elevations, grid, origin)
    return mesh, terrain_glb(zone_id, mesh)
