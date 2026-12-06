"""Compressione meshopt dei GLB, delegata a Node (M3.4, ADR-0014).

La pipeline scrive GLB già quantizzati (`gltf.py`): le scelte con perdita sono qui in Python,
testate con pytest. Il passo finale è il codec **senza perdita** di meshoptimizer
(`EXT_meshopt_compression`, glossario: "Compressione: meshopt e KTX2"), che esiste in forma
ufficiale solo per C++ e JavaScript: lo esegue `scripts/compress-glb.ts` con le stesse
librerie e versioni del modello di prova (ADR-0008), già fissate in `package-lock.json`.

Il processo Node riceve il GLB su stdin e restituisce quello compresso su stdout: niente file
temporanei, e l'impronta del manifest si calcola sui byte finali. Richiede `node` nel PATH
(la versione di `.nvmrc`) e le dipendenze installate con `npm ci` nella radice del repo.
"""

from __future__ import annotations

import shutil
import subprocess
from collections.abc import Callable

from palazzolo_pipeline.world import REPO_ROOT

#: Funzione che comprime un GLB: si può sostituire nei test.
type Compressor = Callable[[bytes], bytes]

COMPRESS_SCRIPT = REPO_ROOT / "scripts" / "compress-glb.ts"
#: Un GLB di zona si comprime in meno di un secondo; il limite evita attese infinite.
TIMEOUT_S = 120


class CompressionError(RuntimeError):
    """Node assente o compressione fallita."""


def meshopt_compress(data: bytes) -> bytes:
    """Il GLB compresso con meshopt (vedi docstring del modulo)."""
    node = shutil.which("node")
    if node is None:
        raise CompressionError("node not found: install Node (`nvm use`) and run `npm ci`")
    try:
        result = subprocess.run(  # noqa: S603 - comando e argomenti sono costanti nostre
            [node, str(COMPRESS_SCRIPT)],
            input=data,
            capture_output=True,
            check=True,
            timeout=TIMEOUT_S,
            cwd=REPO_ROOT,
        )
    except subprocess.CalledProcessError as error:
        detail = error.stderr.decode(errors="replace").strip().splitlines()
        message = detail[-1] if detail else f"exit code {error.returncode}"
        raise CompressionError(f"meshopt compression failed: {message}") from error
    except subprocess.TimeoutExpired as error:
        raise CompressionError(f"meshopt compression took more than {TIMEOUT_S} s") from error
    return result.stdout
