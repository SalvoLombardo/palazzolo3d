"""Download delle fonti con checksum e lock (M2.2.2). Nessun test usa la rete."""

from __future__ import annotations

import hashlib
from collections.abc import Iterator
from datetime import date
from pathlib import Path

import pytest

from palazzolo_pipeline.config import SourceConfig
from palazzolo_pipeline.sources.fetch import (
    FetchError,
    LockEntry,
    fetch_source,
    file_sha256,
    read_lock,
    write_lock,
)

SOURCE = SourceConfig(
    id="dem-tile",
    kind="dem",
    url="https://example.org/data/tile.zip",
    license="CC BY 4.0",
    attribution="Example",
    crs="EPSG:32632",
    bounds=(0.0, 0.0, 1.0, 1.0),
)
CONTENT = b"fake GeoTIFF bytes" * 1000
TODAY = date(2026, 12, 5)


def serve(content: bytes, chunk: int = 4096) -> Iterator[bytes]:
    for start in range(0, len(content), chunk):
        yield content[start : start + chunk]


def test_first_fetch_downloads_and_locks_the_checksum(tmp_path: Path) -> None:
    lock: dict[str, LockEntry] = {}
    path, outcome = fetch_source(
        SOURCE, tmp_path, lock, download=lambda url: serve(CONTENT), today=TODAY
    )
    assert outcome == "locked"
    assert path == tmp_path / "tile.zip"
    assert path.read_bytes() == CONTENT
    assert lock["dem-tile"] == LockEntry(
        url=SOURCE.url,
        sha256=hashlib.sha256(CONTENT).hexdigest(),
        size=len(CONTENT),
        retrieved="2026-12-05",
    )


def test_a_file_matching_the_lock_is_not_downloaded_again(tmp_path: Path) -> None:
    lock: dict[str, LockEntry] = {}
    fetch_source(SOURCE, tmp_path, lock, download=lambda url: serve(CONTENT), today=TODAY)
    calls: list[str] = []

    def download(url: str) -> Iterator[bytes]:
        calls.append(url)
        return serve(CONTENT)

    assert fetch_source(SOURCE, tmp_path, lock, download=download)[1] == "up to date"
    assert calls == []


def test_a_missing_file_is_downloaded_and_verified_against_the_lock(tmp_path: Path) -> None:
    lock = {"dem-tile": LockEntry(SOURCE.url, hashlib.sha256(CONTENT).hexdigest(), 1, "x")}
    assert fetch_source(SOURCE, tmp_path, lock, download=lambda url: serve(CONTENT))[1] == (
        "downloaded"
    )
    assert lock["dem-tile"].retrieved == "x"  # la voce del lock non cambia


def test_a_changed_source_stops_the_pipeline_and_leaves_no_file(tmp_path: Path) -> None:
    lock = {"dem-tile": LockEntry(SOURCE.url, "0" * 64, 1, "x")}
    with pytest.raises(FetchError, match="checksum mismatch"):
        fetch_source(SOURCE, tmp_path, lock, download=lambda url: serve(CONTENT))
    assert list(tmp_path.iterdir()) == []
    assert lock["dem-tile"].sha256 == "0" * 64


def test_a_corrupted_local_file_is_replaced(tmp_path: Path) -> None:
    lock = {"dem-tile": LockEntry(SOURCE.url, hashlib.sha256(CONTENT).hexdigest(), 1, "x")}
    (tmp_path / "tile.zip").write_bytes(b"truncated")
    assert fetch_source(SOURCE, tmp_path, lock, download=lambda url: serve(CONTENT))[1] == (
        "downloaded"
    )
    assert file_sha256(tmp_path / "tile.zip") == lock["dem-tile"].sha256


def test_update_lock_accepts_a_changed_source(tmp_path: Path) -> None:
    lock = {"dem-tile": LockEntry(SOURCE.url, "0" * 64, 1, "x")}
    outcome = fetch_source(
        SOURCE, tmp_path, lock, download=lambda url: serve(CONTENT), update_lock=True, today=TODAY
    )[1]
    assert outcome == "lock updated"
    assert lock["dem-tile"].sha256 == hashlib.sha256(CONTENT).hexdigest()


def test_a_new_url_requires_update_lock(tmp_path: Path) -> None:
    lock = {"dem-tile": LockEntry("https://example.org/old.zip", "0" * 64, 1, "x")}
    with pytest.raises(FetchError, match="URL differs from the lock"):
        fetch_source(SOURCE, tmp_path, lock, download=lambda url: serve(CONTENT))


def test_an_interrupted_download_leaves_no_partial_file(tmp_path: Path) -> None:
    def broken(url: str) -> Iterator[bytes]:
        yield b"first part"
        raise OSError("connection reset")

    with pytest.raises(FetchError, match="download failed: connection reset"):
        fetch_source(SOURCE, tmp_path, {}, download=broken)
    assert list(tmp_path.iterdir()) == []


def test_the_lock_round_trips_with_sorted_keys(tmp_path: Path) -> None:
    path = tmp_path / "data" / "manifest.lock.json"
    entries = {
        "b": LockEntry("https://example.org/b", "b" * 64, 2, "2026-12-05"),
        "a": LockEntry("https://example.org/a", "a" * 64, 1, "2026-12-05"),
    }
    write_lock(path, entries)
    assert read_lock(path) == entries
    assert path.read_text().index('"a"') < path.read_text().index('"b"')
    assert read_lock(tmp_path / "missing.json") == {}
