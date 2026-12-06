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

**Quantizzazione (M3.4, ADR-0014).** Su richiesta (`GltfMesh.quantization_step`), posizioni e
normali si scrivono come interi invece che float32, con l'estensione `KHR_mesh_quantization`
(glossario: "Quantizzazione"):

- posizioni: uint16, multipli interi di un passo fisso (1 cm per gli edifici) a partire dal
  minimo della mesh; il nodo porta traslazione (il minimo) e scala (il passo), così la GPU
  ritrova i metri senza che il file contenga float. Errore massimo: mezzo passo;
- normali: int8 "normalizzati" (127 = 1,0): per l'illuminazione un errore di 1/127 non si vede.

Gli interi, a differenza dei float, si comprimono molto bene con meshopt (passo successivo,
fuori da Python: `scripts/compress-glb.ts`). Ogni elemento di un attributo per vertice deve
iniziare a un multiplo di 4 byte: tre uint16 (6 byte) si allargano a 8, tre int8 a 4, con
un componente di riempimento a zero (`byteStride`).
"""

from __future__ import annotations

import json
import struct
from collections.abc import Mapping
from dataclasses import dataclass, field

import numpy as np
import numpy.typing as npt

# Costanti della specifica glTF 2.0 (sono i codici delle costanti WebGL corrispondenti).
_BYTE = 5120
_UNSIGNED_BYTE = 5121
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
#: Valore massimo di una coordinata quantizzata (uint16).
_MAX_QUANTIZED = 65535
_KHR_MESH_QUANTIZATION = "KHR_mesh_quantization"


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
    #: Colore per vertice (n, 3), RGB **lineare** in [0, 1], o `None`. Si scrive come
    #: `COLOR_0` a 8 bit; GLTFLoader lo moltiplica per il colore del materiale: così più tipi
    #: di superficie stanno in una sola mesh e una sola draw call (le strade, M3.5).
    colors: npt.NDArray[np.float32] | None = None
    #: Passo della quantizzazione delle posizioni in metri (vedi docstring del modulo), o
    #: `None` per scrivere float32 (il terreno: i vertici sul bordo comune a due zone devono
    #: coincidere esattamente, ADR-0010).
    quantization_step: float | None = None


@dataclass(frozen=True, slots=True)
class QuantizedPositions:
    """Posizioni come interi: `origin + values * step` restituisce i metri."""

    values: npt.NDArray[np.uint16]  # (n, 3)
    origin: tuple[float, float, float]
    step: float

    def dequantized(self) -> npt.NDArray[np.float64]:
        """Le posizioni che la GPU ricostruirà: servono per le scatole del manifest."""
        return np.asarray(self.origin) + self.values.astype(np.float64) * self.step


def quantize_positions(positions: npt.NDArray[np.float32], step: float) -> QuantizedPositions:
    """Posizioni arrotondate al passo, a partire dal minimo di ogni asse."""
    low = positions.min(axis=0).astype(np.float64)
    values = np.rint((positions.astype(np.float64) - low) / step)
    if values.max() > _MAX_QUANTIZED:
        extent = float((positions.max(axis=0) - positions.min(axis=0)).max())
        raise ValueError(f"mesh spans {extent:.1f} m: too large for a {step} m step in uint16")
    origin = (float(low[0]), float(low[1]), float(low[2]))
    return QuantizedPositions(values.astype(np.uint16), origin, step)


def _padded(array: npt.NDArray[np.generic], dtype: str) -> npt.NDArray[np.generic]:
    """Elementi VEC3 allargati a 4 componenti (l'ultimo a zero) per l'allineamento a 4 byte."""
    padded = np.zeros((len(array), 4), dtype=dtype)
    padded[:, :3] = array
    return padded


def encode_glb(mesh: GltfMesh, *, generator: str) -> bytes:
    """Il contenuto di un file GLB con la sola `mesh` nella scena."""
    vertex_count = len(mesh.positions)
    if mesh.positions.shape != (vertex_count, 3) or mesh.normals.shape != (vertex_count, 3):
        raise ValueError("positions and normals must be (n, 3) arrays of the same length")
    if mesh.triangles.size == 0 or int(mesh.triangles.max()) >= vertex_count:
        raise ValueError("triangles must reference existing vertices")

    if mesh.colors is not None and mesh.colors.shape != (vertex_count, 3):
        raise ValueError("colors must be an (n, 3) array like positions")
    for name, values in mesh.custom_attributes.items():
        if not name.startswith("_") or values.shape != (vertex_count,):
            raise ValueError(f"custom attribute {name!r} must start with '_' and have n values")

    node: dict[str, object] = {"name": mesh.name, "mesh": 0}
    position_accessor: dict[str, object]
    normal_accessor: dict[str, object]
    vertex_views: list[tuple[npt.NDArray[np.generic], int | None]]
    if mesh.quantization_step is None:
        positions = np.ascontiguousarray(mesh.positions, dtype="<f4")
        normals = np.ascontiguousarray(mesh.normals, dtype="<f4")
        position_accessor = {
            "componentType": _FLOAT,
            # Obbligatori per POSITION: il loader li usa come bounding box senza leggere i
            # vertici. Devono essere i valori float32 esatti, non arrotondati.
            "min": [float(v) for v in positions.min(axis=0)],
            "max": [float(v) for v in positions.max(axis=0)],
        }
        normal_accessor = {"componentType": _FLOAT}
        vertex_views = [(positions, None), (normals, None)]
    else:
        quantized = quantize_positions(mesh.positions, mesh.quantization_step)
        # Il nodo riporta gli interi in metri: prima la scala (il passo), poi la traslazione.
        node["translation"] = list(quantized.origin)
        node["scale"] = [mesh.quantization_step] * 3
        normals_i8 = np.clip(np.rint(mesh.normals.astype(np.float64) * 127), -127, 127)
        position_accessor = {
            "componentType": _UNSIGNED_SHORT,
            # Con la quantizzazione min e max sono negli interi dell'accessor.
            "min": [int(v) for v in quantized.values.min(axis=0)],
            "max": [int(v) for v in quantized.values.max(axis=0)],
        }
        normal_accessor = {"componentType": _BYTE, "normalized": True}
        vertex_views = [
            (_padded(quantized.values, "<u2"), 8),
            (_padded(normals_i8, "<i1"), 4),
        ]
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
    # attributi in più né quantizzazione il file è identico a prima (i GLB del terreno non
    # cambiano).
    color_views: list[tuple[npt.NDArray[np.generic], int, int | None]] = []
    if mesh.colors is not None:
        # RGBA a 8 bit (4 byte, già allineati): l'alfa è sempre opaco.
        rgba = np.full((vertex_count, 4), 255, dtype="<u1")
        rgba[:, :3] = np.clip(np.rint(mesh.colors.astype(np.float64) * 255), 0, 255)
        color_views.append((rgba, _ARRAY_BUFFER, None))
    slices: list[tuple[npt.NDArray[np.generic], int, int | None]] = [
        *((array, _ARRAY_BUFFER, stride) for array, stride in vertex_views),
        *color_views,
        *((values, _ARRAY_BUFFER, None) for _, values in custom),
        (indices, _ELEMENT_ARRAY_BUFFER, None),
    ]
    for array, target, stride in slices:
        # Ogni fetta inizia a un multiplo di 4 byte: la specifica lo richiede perché la GPU
        # legge i float32 allineati.
        offset = len(binary)
        binary += array.tobytes()
        view = {"buffer": 0, "byteOffset": offset, "byteLength": array.nbytes}
        if stride is not None:
            view["byteStride"] = stride
        views.append({**view, "target": target})
        binary += b"\x00" * (-len(binary) % 4)

    extensions = [_KHR_MESH_QUANTIZATION] if mesh.quantization_step is not None else []
    document = {
        "asset": {"version": "2.0", "generator": generator},
        # "Required": un loader che non conosce la quantizzazione deve rifiutare il file, non
        # mostrare interi scambiati per metri.
        **({"extensionsUsed": extensions, "extensionsRequired": extensions} if extensions else {}),
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [node],
        "meshes": [
            {
                "name": mesh.name,
                "primitives": [
                    {
                        "attributes": {
                            "POSITION": 0,
                            "NORMAL": 1,
                            **({"COLOR_0": 2} if color_views else {}),
                            **{
                                name: 2 + len(color_views) + i for i, (name, _) in enumerate(custom)
                            },
                        },
                        "indices": 2 + len(color_views) + len(custom),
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
                "componentType": position_accessor["componentType"],
                "count": vertex_count,
                "type": "VEC3",
                **{k: v for k, v in position_accessor.items() if k != "componentType"},
            },
            {
                "bufferView": 1,
                "componentType": normal_accessor["componentType"],
                **({"normalized": True} if "normalized" in normal_accessor else {}),
                "count": vertex_count,
                "type": "VEC3",
            },
            *(
                {
                    "bufferView": 2,
                    "componentType": _UNSIGNED_BYTE,
                    "normalized": True,
                    "count": vertex_count,
                    "type": "VEC4",
                }
                for _ in color_views
            ),
            *(
                {
                    "bufferView": 2 + len(color_views) + i,
                    "componentType": _FLOAT,
                    "count": vertex_count,
                    "type": "SCALAR",
                }
                for i in range(len(custom))
            ),
            {
                "bufferView": 2 + len(color_views) + len(custom),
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
