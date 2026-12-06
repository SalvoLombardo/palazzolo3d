"""Scrittura dei GLB (M2.3.3).

Il file viene riletto con un lettore scritto qui, seguendo la specifica glTF 2.0: struttura
del contenitore, allineamenti, accessor e dati devono tornare identici.
"""

from __future__ import annotations

import dataclasses
import json
import struct
from typing import Any

import numpy as np
import numpy.typing as npt
import pytest

from palazzolo_pipeline.gltf import GltfMesh, PbrMaterial, encode_glb

MATERIAL = PbrMaterial(name="test", base_color=(0.5, 0.25, 0.125, 1.0))
COMPONENT_DTYPES = {5126: "<f4", 5123: "<u2", 5125: "<u4"}
COMPONENTS = {"SCALAR": 1, "VEC3": 3}


def quad(offset: float = 0.0) -> GltfMesh:
    positions = np.array([[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], dtype=np.float32) + offset
    normals = np.tile(np.array([0, 1, 0], dtype=np.float32), (4, 1))
    triangles = np.array([[0, 2, 1], [0, 3, 2]], dtype=np.uint32)
    return GltfMesh("quad", positions, normals, triangles, MATERIAL, extras={"surface": 2})


def read_glb(data: bytes) -> tuple[dict[str, Any], bytes]:
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert (magic, version, length) == (b"glTF", 2, len(data))
    json_length, json_type = struct.unpack_from("<I4s", data, 12)
    assert json_type == b"JSON"
    assert json_length % 4 == 0
    document = json.loads(data[20 : 20 + json_length])
    bin_header = 20 + json_length
    bin_length, bin_type = struct.unpack_from("<I4s", data, bin_header)
    assert bin_type == b"BIN\x00"
    assert bin_length % 4 == 0
    assert bin_header + 8 + bin_length == len(data)
    return document, data[bin_header + 8 :]


def accessor(document: dict[str, Any], binary: bytes, index: int) -> npt.NDArray[Any]:
    spec = document["accessors"][index]
    view = document["bufferViews"][spec["bufferView"]]
    assert view["byteOffset"] % 4 == 0
    dtype = np.dtype(COMPONENT_DTYPES[spec["componentType"]])
    width = COMPONENTS[spec["type"]]
    assert view["byteLength"] == spec["count"] * width * dtype.itemsize
    raw = binary[view["byteOffset"] : view["byteOffset"] + view["byteLength"]]
    return np.frombuffer(raw, dtype=dtype).reshape(spec["count"], width)


def test_the_glb_round_trips_through_an_independent_reader() -> None:
    mesh = quad(offset=-0.5)
    document, binary = read_glb(encode_glb(mesh, generator="test 1.0"))

    assert document["asset"] == {"version": "2.0", "generator": "test 1.0"}
    assert document["buffers"] == [{"byteLength": len(binary)}]
    primitive = document["meshes"][0]["primitives"][0]
    assert primitive["mode"] == 4  # triangoli
    assert document["meshes"][0]["extras"] == {"surface": 2}

    positions = accessor(document, binary, primitive["attributes"]["POSITION"])
    normals = accessor(document, binary, primitive["attributes"]["NORMAL"])
    indices = accessor(document, binary, primitive["indices"])
    np.testing.assert_array_equal(positions, mesh.positions)
    np.testing.assert_array_equal(normals, mesh.normals)
    np.testing.assert_array_equal(indices.reshape(-1, 3), mesh.triangles)
    assert indices.dtype == np.dtype("<u2")  # pochi vertici: indici a 16 bit

    position_spec = document["accessors"][primitive["attributes"]["POSITION"]]
    assert position_spec["min"] == [-0.5, -0.5, -0.5]
    assert position_spec["max"] == [0.5, -0.5, 0.5]


def test_the_material_is_pbr_metallic_roughness() -> None:
    document, _ = read_glb(encode_glb(quad(), generator="test"))
    assert document["materials"] == [
        {
            "name": "test",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.5, 0.25, 0.125, 1.0],
                "metallicFactor": 0.0,
                "roughnessFactor": 1.0,
            },
        }
    ]
    assert document["meshes"][0]["primitives"][0]["material"] == 0


def test_large_meshes_switch_to_32_bit_indices() -> None:
    count = 65_536  # un vertice oltre il limite dei 16 bit (65535 è riservato)
    positions = np.zeros((count, 3), dtype=np.float32)
    positions[:, 0] = np.arange(count)
    normals = np.tile(np.array([0, 1, 0], dtype=np.float32), (count, 1))
    triangles = np.array([[0, 1, count - 1]], dtype=np.uint32)
    mesh = GltfMesh("big", positions, normals, triangles, MATERIAL)
    document, binary = read_glb(encode_glb(mesh, generator="test"))
    indices = accessor(document, binary, document["meshes"][0]["primitives"][0]["indices"])
    assert indices.dtype == np.dtype("<u4")
    assert indices.ravel().tolist() == [0, 1, count - 1]
    assert "extras" not in document["meshes"][0]


def test_odd_sizes_are_padded_to_four_bytes() -> None:
    # Tre indici a 16 bit = 6 byte: il blocco BIN va completato a 8.
    positions = np.eye(3, dtype=np.float32)
    normals = np.tile(np.array([0, 1, 0], dtype=np.float32), (3, 1))
    mesh = GltfMesh("odd", positions, normals, np.array([[0, 1, 2]], dtype=np.uint32), MATERIAL)
    data = encode_glb(mesh, generator="x")
    assert len(data) % 4 == 0
    read_glb(data)  # le asserzioni del lettore controllano gli allineamenti


def test_the_same_mesh_gives_the_same_bytes() -> None:
    assert encode_glb(quad(), generator="test") == encode_glb(quad(), generator="test")


def test_application_attributes_and_list_extras_are_written() -> None:
    ids = np.array([0, 0, 1, 1], dtype=np.float32)
    mesh = dataclasses.replace(
        quad(), extras={"buildingIds": ["way/1", "way/2"]}, custom_attributes={"_BUILDING_ID": ids}
    )
    document, binary = read_glb(encode_glb(mesh, generator="test"))

    primitive = document["meshes"][0]["primitives"][0]
    assert document["meshes"][0]["extras"] == {"buildingIds": ["way/1", "way/2"]}
    assert list(primitive["attributes"]) == ["POSITION", "NORMAL", "_BUILDING_ID"]
    building_ids = accessor(document, binary, primitive["attributes"]["_BUILDING_ID"])
    np.testing.assert_array_equal(building_ids.ravel(), ids)
    # Gli indici vengono dopo gli attributi e restano leggibili.
    indices = accessor(document, binary, primitive["indices"])
    np.testing.assert_array_equal(indices.reshape(-1, 3), mesh.triangles)


@pytest.mark.parametrize(
    "attributes",
    [
        {"BUILDING_ID": np.zeros(4, np.float32)},  # manca il `_` iniziale
        {"_BUILDING_ID": np.zeros(3, np.float32)},  # un valore in meno dei vertici
    ],
    ids=["no-underscore", "wrong-count"],
)
def test_invalid_application_attributes_are_rejected(
    attributes: dict[str, npt.NDArray[np.float32]],
) -> None:
    mesh = dataclasses.replace(quad(), custom_attributes=attributes)
    with pytest.raises(ValueError, match="must start with"):
        encode_glb(mesh, generator="test")


@pytest.mark.parametrize(
    "broken",
    [
        GltfMesh(
            "no-normals",
            np.zeros((3, 3), np.float32),
            np.zeros((2, 3), np.float32),
            np.array([[0, 1, 2]], np.uint32),
            MATERIAL,
        ),
        GltfMesh(
            "bad-index",
            np.zeros((3, 3), np.float32),
            np.zeros((3, 3), np.float32),
            np.array([[0, 1, 3]], np.uint32),
            MATERIAL,
        ),
    ],
    ids=lambda mesh: mesh.name,
)
def test_inconsistent_meshes_are_rejected(broken: GltfMesh) -> None:
    with pytest.raises(ValueError, match="must"):
        encode_glb(broken, generator="test")
