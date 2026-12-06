"""Download delle fonti con checksum fissati in `data/manifest.lock.json`.

Come `package-lock.json` per le dipendenze: la configurazione dice *cosa* scaricare, il lock
fissa *quale versione esatta* (sha256 e dimensione). Se la fonte pubblica un file diverso,
la pipeline si ferma: un DEM cambiato in silenzio cambierebbe il terreno senza che nessuno
se ne accorga. Aggiornare è una scelta esplicita (`fetch --update-lock`), in una PR.
"""

from __future__ import annotations

import hashlib
import json
import ssl
import urllib.request
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import certifi

from palazzolo_pipeline import __version__
from palazzolo_pipeline.config import SourceConfig

CHUNK_SIZE = 1 << 20  # 1 MiB: memoria costante anche per file da centinaia di MB
TIMEOUT_SECONDS = 60
# Nessun dato personale nell'intestazione: solo il nome e la versione dello strumento.
USER_AGENT = f"palazzolo3d-pipeline/{__version__}"

type Downloader = Callable[[str], Iterator[bytes]]


class FetchError(RuntimeError):
    """Download fallito o file diverso da quello fissato nel lock."""


@dataclass(frozen=True, slots=True)
class LockEntry:
    url: str
    sha256: str
    size: int
    retrieved: str  # data ISO del download che ha fissato la voce


def http_download(url: str) -> Iterator[bytes]:
    """Scarica `url` a blocchi. Solo HTTPS: lo garantisce la convalida della configurazione."""
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})  # noqa: S310
    # Certificati di certifi invece di quelli del sistema: il Python ufficiale per macOS non
    # usa il portachiavi, e così la verifica TLS funziona uguale su ogni macchina e in CI.
    context = ssl.create_default_context(cafile=certifi.where())
    with urllib.request.urlopen(  # noqa: S310
        request, timeout=TIMEOUT_SECONDS, context=context
    ) as response:
        while chunk := response.read(CHUNK_SIZE):
            yield chunk


def read_lock(path: Path) -> dict[str, LockEntry]:
    if not path.exists():
        return {}
    raw: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return {source_id: LockEntry(**entry) for source_id, entry in raw["sources"].items()}


def write_lock(path: Path, entries: dict[str, LockEntry]) -> None:
    # Chiavi ordinate e formato fisso: il file cambia solo quando cambia davvero una voce.
    content = {
        "description": (
            "Exact versions of the downloaded sources (docs/data-pipeline.md). "
            "Written by `palazzolo-pipeline fetch`; change only with --update-lock."
        ),
        "sources": {
            source_id: {
                "url": entry.url,
                "sha256": entry.sha256,
                "size": entry.size,
                "retrieved": entry.retrieved,
            }
            for source_id, entry in sorted(entries.items())
        },
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, indent=2) + "\n", encoding="utf-8")


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while chunk := file.read(CHUNK_SIZE):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_source(
    source: SourceConfig,
    raw_dir: Path,
    lock: dict[str, LockEntry],
    *,
    download: Downloader = http_download,
    update_lock: bool = False,
    today: date | None = None,
) -> tuple[Path, str]:
    """Garantisce che `raw_dir/<file>` sia la versione fissata nel lock.

    Restituisce il percorso e cosa è successo (`"up to date"`, `"downloaded"`, `"locked"`,
    `"lock updated"`). Aggiorna `lock` in memoria; scriverlo su disco spetta al chiamante.
    """
    target = raw_dir / source.filename
    entry = lock.get(source.id)
    if entry is not None and entry.url != source.url and not update_lock:
        raise FetchError(
            f"{source.id}: the configured URL differs from the lock "
            f"({entry.url}); run `fetch --update-lock` to accept the new source"
        )
    if entry is not None and target.exists() and file_sha256(target) == entry.sha256:
        return target, "up to date"

    # Si scrive su un file temporaneo e lo si rinomina solo se il contenuto è quello giusto:
    # un download interrotto o diverso non lascia mai un file "valido" a metà.
    raw_dir.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.name + ".part")
    digest = hashlib.sha256()
    size = 0
    try:
        with partial.open("wb") as file:
            for chunk in download(source.url):
                digest.update(chunk)
                size += len(chunk)
                file.write(chunk)
    except OSError as error:
        partial.unlink(missing_ok=True)
        raise FetchError(f"{source.id}: download failed: {error}") from error

    sha256 = digest.hexdigest()
    if entry is not None and sha256 != entry.sha256 and not update_lock:
        partial.unlink()
        raise FetchError(
            f"{source.id}: checksum mismatch: expected {entry.sha256}, got {sha256}. "
            "The source has changed: check it, then run `fetch --update-lock`"
        )
    partial.replace(target)

    if entry is not None and sha256 == entry.sha256 and entry.url == source.url:
        return target, "downloaded"
    lock[source.id] = LockEntry(
        url=source.url,
        sha256=sha256,
        size=size,
        retrieved=(today or date.today()).isoformat(),
    )
    return target, "locked" if entry is None else "lock updated"
