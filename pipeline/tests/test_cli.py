"""Test dell'interfaccia a riga di comando."""

from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path

import pytest

from palazzolo_pipeline import __version__
from palazzolo_pipeline.cli import (
    EXIT_CONFIG_ERROR,
    EXIT_NOT_IMPLEMENTED,
    build_parser,
    main,
)


def test_version_is_printed(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exit_info:
        main(["--version"])
    assert exit_info.value.code == 0
    assert __version__ in capsys.readouterr().out


def test_a_command_is_required() -> None:
    with pytest.raises(SystemExit) as exit_info:
        main([])
    assert exit_info.value.code == 2  # convenzione di argparse per l'uso errato


def test_unknown_commands_are_rejected() -> None:
    with pytest.raises(SystemExit) as exit_info:
        main(["deploy"])
    assert exit_info.value.code == 2


def test_build_accepts_an_optional_zone() -> None:
    args = build_parser().parse_args(["build", "--zone", "piazza-san-paolo"])
    assert args.command == "build"
    assert args.zone == "piazza-san-paolo"


@pytest.mark.parametrize("command", ["build", "validate"])
def test_commands_exist_but_are_not_implemented_yet(
    command: str, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main([command]) == EXIT_NOT_IMPLEMENTED
    assert "not implemented yet" in capsys.readouterr().err


def test_build_with_an_unknown_zone_fails_early(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["build", "--zone", "piazza-inesistente"]) == EXIT_CONFIG_ERROR
    assert "Unknown zone 'piazza-inesistente'" in capsys.readouterr().err


def test_an_invalid_config_path_fails_cleanly(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["--config", str(tmp_path / "nope.toml"), "fetch"]) == EXIT_CONFIG_ERROR
    assert "Configuration file not found" in capsys.readouterr().err


def test_an_invalid_world_file_stops_every_command(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    world = tmp_path / "world.json"
    world.write_text('{"crs": "EPSG:4326"}', encoding="utf-8")
    assert main(["--world", str(world), "fetch"]) == EXIT_CONFIG_ERROR
    assert "does not match schemas/world.schema.json" in capsys.readouterr().err


def _fake_download(url: str) -> Iterator[bytes]:
    yield f"content of {url}".encode()


def test_fetch_downloads_the_configured_sources_and_writes_the_lock(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["fetch", "--data-dir", str(tmp_path)], download=_fake_download) == 0
    assert "tinitaly-w41010: locked (w41010_s10.zip)" in capsys.readouterr().out
    assert (tmp_path / "raw" / "w41010_s10.zip").exists()
    lock = json.loads((tmp_path / "manifest.lock.json").read_text())
    assert set(lock["sources"]) == {"tinitaly-w41010"}

    # Seconda esecuzione: il file c'è ed è quello fissato, niente da scaricare.
    def no_download(url: str) -> Iterator[bytes]:
        raise AssertionError(f"unexpected download of {url}")

    assert main(["fetch", "--data-dir", str(tmp_path)], download=no_download) == 0
    assert "up to date" in capsys.readouterr().out


def test_fetch_stops_when_a_source_has_changed(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["fetch", "--data-dir", str(tmp_path)], download=_fake_download) == 0
    (tmp_path / "raw" / "w41010_s10.zip").unlink()

    def changed(url: str) -> Iterator[bytes]:
        yield b"a different file"

    assert main(["fetch", "--data-dir", str(tmp_path)], download=changed) == EXIT_CONFIG_ERROR
    assert "checksum mismatch" in capsys.readouterr().err
    assert main(["fetch", "--data-dir", str(tmp_path), "--update-lock"], download=changed) == 0
    assert "lock updated" in capsys.readouterr().out


def test_fetch_refuses_sources_that_miss_the_area_of_interest(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    config = tmp_path / "palazzolo.toml"
    config.write_text(
        """crs = "EPSG:32633"
[[sources]]
id = "elsewhere"
kind = "dem"
url = "https://example.org/tile.zip"
license = "CC BY 4.0"
attribution = "Someone"
crs = "EPSG:32632"
bounds = [0, 0, 1000, 1000]
""",
        encoding="utf-8",
    )
    args = ["--config", str(config), "fetch", "--data-dir", str(tmp_path)]
    assert main(args, download=_fake_download) == EXIT_CONFIG_ERROR
    assert "do not cover the area of interest" in capsys.readouterr().err


def test_prepare_requires_fetch_first(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["prepare", "--data-dir", str(tmp_path)]) == EXIT_CONFIG_ERROR
    assert "run `fetch` first" in capsys.readouterr().err


def test_prepare_writes_one_working_raster_per_zone(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    import zipfile

    from test_terrain_raster import write_synthetic_dem

    # Un DEM sintetico con lo stesso nome del riquadro configurato.
    tif = tmp_path / "dem.tif"
    write_synthetic_dem(tif)
    (tmp_path / "raw").mkdir()
    with zipfile.ZipFile(tmp_path / "raw" / "w41010_s10.zip", "w") as archive:
        archive.write(tif, "w41010_s10/w41010_s10.tif")

    args = ["prepare", "--zone", "piazza-del-popolo", "--data-dir", str(tmp_path)]
    assert main(args) == 0
    assert "piazza-del-popolo: 24x25 nodes" in capsys.readouterr().out
    assert (tmp_path / "work" / "terrain" / "piazza-del-popolo.tif").exists()
    assert not (tmp_path / "work" / "terrain" / "piazza-san-paolo.tif").exists()
