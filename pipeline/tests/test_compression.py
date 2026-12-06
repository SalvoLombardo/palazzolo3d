"""Compressione meshopt con Node (M3.4).

Il contenuto della compressione (senza perdita, deterministica) è verificato da Vitest in
`scripts/lib/meshopt.test.ts`; qui si verifica il collegamento: Node viene chiamato davvero,
e i guasti diventano errori leggibili.
"""

from __future__ import annotations

import shutil
import subprocess

import numpy as np
import pytest
from test_gltf import MATERIAL, read_glb

from palazzolo_pipeline import compression
from palazzolo_pipeline.compression import CompressionError, meshopt_compress
from palazzolo_pipeline.gltf import GltfMesh, encode_glb


def _quantized_glb() -> bytes:
    positions = np.array([[0, 0, 0], [10, 0, 0], [10, 5, 0], [0, 5, 0]], dtype=np.float32)
    normals = np.tile(np.array([0, 0, 1], dtype=np.float32), (4, 1))
    triangles = np.array([[0, 1, 2], [0, 2, 3]], dtype=np.uint32)
    mesh = GltfMesh("q", positions, normals, triangles, MATERIAL, quantization_step=0.01)
    return encode_glb(mesh, generator="test")


def test_node_compresses_the_glb_with_meshopt() -> None:
    compressed = meshopt_compress(_quantized_glb())
    document, _ = read_glb(compressed)
    assert sorted(document["extensionsRequired"]) == [
        "EXT_meshopt_compression",
        "KHR_mesh_quantization",
    ]
    assert meshopt_compress(_quantized_glb()) == compressed  # deterministica


def test_a_missing_node_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(shutil, "which", lambda _: None)
    with pytest.raises(CompressionError, match="node not found"):
        meshopt_compress(b"")


def test_a_failing_script_reports_its_last_error_line() -> None:
    # Un GLB invalido: glTF Transform lo rifiuta e il processo esce con errore.
    with pytest.raises(CompressionError, match=r"meshopt compression failed: .+"):
        meshopt_compress(b"not a glb")


def test_a_hanging_script_is_stopped(monkeypatch: pytest.MonkeyPatch) -> None:
    def hang(*_args: object, **_kwargs: object) -> None:
        raise subprocess.TimeoutExpired(cmd="node", timeout=compression.TIMEOUT_S)

    monkeypatch.setattr(subprocess, "run", hang)
    with pytest.raises(CompressionError, match="more than"):
        meshopt_compress(b"")
