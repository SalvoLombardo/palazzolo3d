"""Scrittura di file GLB (glTF 2.0 binario), deterministica (M2.3.3, ADR-0011).

glTF è il formato di scambio 3D pensato per il web (glossario: "glTF e GLB"): una
descrizione JSON della scena più i dati binari dei vertici, che la GPU riceve così come sono.
Il GLB mette i due pezzi in un solo file:

    intestazione (12 byte) | blocco JSON | blocco BIN

Il JSON non contiene numeri dei vertici ma "puntatori" a fette del blocco binario:

- un **buffer** è il blocco BIN intero;
- una **bufferView** è una fetta contigua del buffer (per esempio tutte le posizioni);
- un **accessor** dice come leggere una bufferView: tipo dei numeri (float32, uint16…),
  quanti per elemento (VEC3, SCALAR) e quanti elementi.

Perché scriverlo noi invece di usare trimesh: ci serve un sottoinsieme minimo (una mesh
indicizzata con posizioni, normali e un materiale), che sta in un centinaio di righe
leggibili; il risultato è identico byte per byte a ogni esecuzione (nessuna data, nessun
ordine casuale delle chiavi) e non aggiunge dipendenze.

Tutto è little-endian, come chiede la specifica: da qui i tipi numpy espliciti `<f4`, `<u2`,
`<u4`.
"""

from __future__ import annotations

import json
import struct
from collections.abc import Mapping
from dataclasses import dataclass, field

import numpy as np
import numpy.typing as npt

# Costanti della specifica glTF 2.0 (sono i codici delle costanti WebGL corrispondenti).
_FLOAT = 5126
_UNSIGNED_SHORT = 5123
_UNSIGNED_INT = 5125
_ARRAY_BUFFER = 34962  # dati per vertice
_ELEMENT_ARRAY_BUFFER = 34963  # indici
_TRIANGLES = 4

_GLB_MAGIC = b"glTF"
_GLB_VERSION = 2
_CHUNK_JSON = b"JSON"
_CHUNK_BIN = b"BIN\x00"

#: Con indici a 16 bit il valore 65535 è riservato (primitive restart): al massimo 65535
#: vertici, cioè indici da 0 a 65534. Oltre si passa a 32 bit.
_MAX_UINT16_VERTICES = 65535


@dataclass(frozen=True, slots=True)
class PbrMaterial:
    """Materiale PBR metallic-roughness (glossario: "Materiali PBR").

    `base_color` è RGBA in spazio colore **lineare**, come vuole glTF (glossario: "Spazio
    colore e tone mapping"): un colore preso da un selettore sRGB va prima convertito.
    """

    name: str
    base_color: tuple[float, float, float, float]
    metallic: float = 0.0
    roughness: float = 1.0


@dataclass(frozen=True, slots=True)
class GltfMesh:
    """Una mesh indicizzata a triangoli, con un solo materiale."""

    name: str
    positions: npt.NDArray[np.float32]  # (n, 3)
    normals: npt.NDArray[np.float32]  # (n, 3), unitarie
    triangles: npt.NDArray[np.uint32]  # (m, 3)
    material: PbrMaterial
    #: Dati liberi dell'applicazione: GLTFLoader di Three.js li copia in `mesh.userData`.
    extras: Mapping[str, int | float | str | list[str]] = field(default_factory=dict)
    #: Attributi per vertice dell'applicazione (un float32 per vertice). La specifica vuole che
    #: il nome inizi con `_` (es. `_BUILDING_ID`); GLTFLoader lo rende minuscolo (`_building_id`).
    custom_attributes: Mapping[str, npt.NDArray[np.float32]] = field(default_factory=dict)


def encode_glb(mesh: GltfMesh, *, generator: str) -> bytes:
    """Il contenuto di un file GLB con la sola `mesh` nella scena."""
    vertex_count = len(mesh.positions)
    if mesh.positions.shape != (vertex_count, 3) or mesh.normals.shape != (vertex_count, 3):
        raise ValueError("positions and normals must be (n, 3) arrays of the same length")
    if mesh.triangles.size == 0 or int(mesh.triangles.max()) >= vertex_count:
        raise ValueError("triangles must reference existing vertices")

    for name, values in mesh.custom_attributes.items():
        if not name.startswith("_") or values.shape != (vertex_count,):
            raise ValueError(f"custom attribute {name!r} must start with '_' and have n values")

    positions = np.ascontiguousarray(mesh.positions, dtype="<f4")
    normals = np.ascontiguousarray(mesh.normals, dtype="<f4")
    custom = [
        (name, np.ascontiguousarray(values, dtype="<f4"))
        for name, values in mesh.custom_attributes.items()
    ]
    # Indici a 16 bit quando bastano: metà dei byte, ed è il caso di quasi tutte le zone.
    small = vertex_count <= _MAX_UINT16_VERTICES
    indices = np.ascontiguousarray(mesh.triangles.ravel(), dtype="<u2" if small else "<u4")

    binary = bytearray()
    views: list[dict[str, int]] = []
    # Ordine delle fette: posizioni, normali, attributi dell'applicazione, indici. Senza
    # attributi in più il file è identico a prima (i GLB del terreno non cambiano).
    for array, target in (
        (positions, _ARRAY_BUFFER),
        (normals, _ARRAY_BUFFER),
        *((values, _ARRAY_BUFFER) for _, values in custom),
        (indices, _ELEMENT_ARRAY_BUFFER),
    ):
        # Ogni fetta inizia a un multiplo di 4 byte: la specifica lo richiede perché la GPU
        # legge i float32 allineati.
        offset = len(binary)
        binary += array.tobytes()
        views.append(
            {"buffer": 0, "byteOffset": offset, "byteLength": array.nbytes, "target": target}
        )
        binary += b"\x00" * (-len(binary) % 4)

    document = {
        "asset": {"version": "2.0", "generator": generator},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": mesh.name, "mesh": 0}],
        "meshes": [
            {
                "name": mesh.name,
                "primitives": [
                    {
                        "attributes": {
                            "POSITION": 0,
                            "NORMAL": 1,
                            **{name: 2 + i for i, (name, _) in enumerate(custom)},
                        },
                        "indices": 2 + len(custom),
                        "material": 0,
                        "mode": _TRIANGLES,
                    }
                ],
                **({"extras": dict(mesh.extras)} if mesh.extras else {}),
            }
        ],
        "materials": [
            {
                "name": mesh.material.name,
                "pbrMetallicRoughness": {
                    "baseColorFactor": list(mesh.material.base_color),
                    "metallicFactor": mesh.material.metallic,
                    "roughnessFactor": mesh.material.roughness,
                },
            }
        ],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": _FLOAT,
                "count": vertex_count,
                "type": "VEC3",
                # Obbligatori per POSITION: il loader li usa come bounding box senza leggere i
                # vertici. Devono essere i valori float32 esatti, non arrotondati.
                "min": [float(v) for v in positions.min(axis=0)],
                "max": [float(v) for v in positions.max(axis=0)],
            },
            {"bufferView": 1, "componentType": _FLOAT, "count": vertex_count, "type": "VEC3"},
            *(
                {
                    "bufferView": 2 + i,
                    "componentType": _FLOAT,
                    "count": vertex_count,
                    "type": "SCALAR",
                }
                for i in range(len(custom))
            ),
            {
                "bufferView": 2 + len(custom),
                "componentType": _UNSIGNED_SHORT if small else _UNSIGNED_INT,
                "count": indices.size,
                "type": "SCALAR",
            },
        ],
        "bufferViews": views,
        "buffers": [{"byteLength": len(binary)}],
    }
    # JSON compatto e con l'ordine delle chiavi scritto qui sopra: stessi byte a ogni esecuzione.
    text = json.dumps(document, separators=(",", ":"), ensure_ascii=False).encode()
    text += b" " * (-len(text) % 4)  # il blocco JSON si completa con spazi, il BIN con zeri

    total = 12 + 8 + len(text) + 8 + len(binary)
    return b"".join(
        [
            struct.pack("<4sII", _GLB_MAGIC, _GLB_VERSION, total),
            struct.pack("<I4s", len(text), _CHUNK_JSON),
            text,
            struct.pack("<I4s", len(binary), _CHUNK_BIN),
            bytes(binary),
        ]
    )
