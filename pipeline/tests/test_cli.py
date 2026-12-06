"""Test dell'interfaccia a riga di comando."""

from __future__ import annotations

import json
import shutil
import zipfile
from collections.abc import Iterator
from pathlib import Path

import pytest

from palazzolo_pipeline import __version__
from palazzolo_pipeline.cli import EXIT_CONFIG_ERROR, build_parser, main
from palazzolo_pipeline.compression import CompressionError
from palazzolo_pipeline.world import REPO_ROOT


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


OSM_FIXTURE = Path(__file__).parent / "fixtures" / "osm" / "overpass-response.json"


def _fake_download(url: str) -> Iterator[bytes]:
    # Overpass risponde in JSON (fixture inventata, vedi test_overpass.py); il resto è finto.
    if "overpass" in url:
        yield OSM_FIXTURE.read_bytes()
    else:
        yield f"content of {url}".encode()


def test_fetch_downloads_the_configured_sources_and_writes_the_lock(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["fetch", "--data-dir", str(tmp_path)], download=_fake_download) == 0
    out = capsys.readouterr().out
    assert "tinitaly-w41010: locked (w41010_s10.zip)" in out
    assert "osm-palazzolo: locked (osm-palazzolo.json)" in out
    assert (tmp_path / "raw" / "w41010_s10.zip").exists()
    lock = json.loads((tmp_path / "manifest.lock.json").read_text())
    assert set(lock["sources"]) == {"osm-palazzolo", "tinitaly-w41010"}
    # Nel lock la query intera, con la data fissa: cambiarla richiede `--update-lock`.
    assert "2026-12-01T00%3A00%3A00Z" in lock["sources"]["osm-palazzolo"]["url"]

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
        if "overpass" in url:
            yield from _fake_download(url)
        else:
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


def _with_synthetic_dem(data_dir: Path) -> Path:
    """Cartella dati con un DEM sintetico al posto del riquadro configurato, e il lock vero."""
    from test_terrain_raster import write_synthetic_dem

    tif = data_dir / "dem.tif"
    (data_dir / "raw").mkdir(parents=True)
    write_synthetic_dem(tif)
    with zipfile.ZipFile(data_dir / "raw" / "w41010_s10.zip", "w") as archive:
        archive.write(tif, "w41010_s10/w41010_s10.tif")
    shutil.copy(REPO_ROOT / "pipeline" / "data" / "manifest.lock.json", data_dir)
    return data_dir


def test_prepare_writes_one_working_raster_per_zone(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _with_synthetic_dem(tmp_path)
    args = ["prepare", "--zone", "piazza-del-popolo", "--data-dir", str(tmp_path)]
    assert main(args) == 0
    assert "piazza-del-popolo: 24x25 nodes" in capsys.readouterr().out
    assert (tmp_path / "work" / "terrain" / "piazza-del-popolo.tif").exists()
    assert not (tmp_path / "work" / "terrain" / "piazza-san-paolo.tif").exists()


def _build(data_dir: Path, output_dir: Path, *extra: str) -> int:
    return main(["build", "--data-dir", str(data_dir), "--output-dir", str(output_dir), *extra])


def test_build_requires_prepare_first(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    _with_synthetic_dem(tmp_path / "data")
    assert _build(tmp_path / "data", tmp_path / "world") == EXIT_CONFIG_ERROR
    assert "run `prepare` first" in capsys.readouterr().err


def test_build_requires_the_sources_in_the_lock(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert _build(tmp_path / "data", tmp_path / "world") == EXIT_CONFIG_ERROR
    assert "not in the lock: run `fetch` first" in capsys.readouterr().err


def test_build_is_deterministic_and_validate_accepts_its_output(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    data = _with_synthetic_dem(tmp_path / "data")
    assert main(["prepare", "--data-dir", str(data)]) == 0

    first, second = tmp_path / "first", tmp_path / "second"
    assert _build(data, first) == 0
    out = capsys.readouterr().out
    assert "piazza-del-popolo:" in out
    # Le due chiese dei luoghi sono monumenti: i loro edifici OSM non si estrudono (M4.3).
    assert "2 buildings replaced by monuments: way/302410132, way/1060285144" in out
    assert _build(data, second) == 0

    files = sorted(path.relative_to(first) for path in first.rglob("*") if path.is_file())
    assert [str(path) for path in files] == [
        "buildings/corso-vittorio-emanuele.glb",
        "buildings/piazza-del-popolo.glb",
        "buildings/piazza-san-paolo.glb",
        "manifest.json",
        "roads/corso-vittorio-emanuele.glb",
        "roads/piazza-del-popolo.glb",
        "roads/piazza-san-paolo.glb",
        "terrain/corso-vittorio-emanuele.glb",
        "terrain/piazza-del-popolo.glb",
        "terrain/piazza-san-paolo.glb",
    ]
    for path in files:  # due esecuzioni, stessi byte (quindi stesso hash)
        assert (first / path).read_bytes() == (second / path).read_bytes(), path

    manifest = json.loads((first / "manifest.json").read_text())
    # Gli edifici sono un layer della zona, e i dati OSM compaiono tra le fonti (ODbL).
    zone = next(z for z in manifest["zones"] if z["id"] == "piazza-del-popolo")
    assert zone["layers"]["buildings"]["file"] == "buildings/piazza-del-popolo.glb"
    assert zone["layers"]["roads"]["file"] == "roads/piazza-del-popolo.glb"
    assert [source["id"] for source in manifest["sources"]][-1] == "osm-palazzolo"
    # Gli edifici sono compressi con meshopt (M3.4); il terreno no (ADR-0014).
    buildings = (first / "buildings" / "piazza-del-popolo.glb").read_bytes()
    terrain = (first / "terrain" / "piazza-del-popolo.glb").read_bytes()
    assert b"EXT_meshopt_compression" in buildings
    assert b"EXT_meshopt_compression" in (first / "roads" / "piazza-del-popolo.glb").read_bytes()
    assert b"EXT_meshopt_compression" not in terrain

    capsys.readouterr()
    assert main(["validate", "--output-dir", str(first)]) == 0
    assert "valid, 3 zones, files match" in capsys.readouterr().out


def test_a_failed_compression_stops_the_build(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    data = _with_synthetic_dem(tmp_path / "data")
    assert main(["prepare", "--data-dir", str(data)]) == 0

    def broken(_data: bytes) -> bytes:
        raise CompressionError("meshopt compression failed: boom")

    args = ["build", "--data-dir", str(data), "--output-dir", str(tmp_path / "world")]
    assert main(args, compress=broken) == EXIT_CONFIG_ERROR
    assert "meshopt compression failed: boom" in capsys.readouterr().err
    assert not (tmp_path / "world" / "manifest.json").exists()


def test_build_requires_the_osm_extract_first(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    data = _with_synthetic_dem(tmp_path / "data")
    assert main(["prepare", "--data-dir", str(data)]) == 0
    capsys.readouterr()
    assert _build(data, tmp_path / "world", "--odbl-dir", str(tmp_path)) == EXIT_CONFIG_ERROR
    assert "run `extract-osm` first" in capsys.readouterr().err


def test_build_stops_on_a_monument_building_missing_from_the_osm_extract(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    data = _with_synthetic_dem(tmp_path / "data")
    assert main(["prepare", "--data-dir", str(data)]) == 0
    places = tmp_path / "places" / "san-paolo"
    places.mkdir(parents=True)
    raw = json.loads((REPO_ROOT / "content" / "places" / "san-paolo" / "place.json").read_text())
    raw["monument"]["osm"] = "way/1"
    (places / "place.json").write_text(json.dumps(raw))
    capsys.readouterr()

    args = ("--places-dir", str(tmp_path / "places"))
    assert _build(data, tmp_path / "world", *args) == EXIT_CONFIG_ERROR
    assert (
        "monument buildings not in buildings.geojson: way/1 (san-paolo)" in capsys.readouterr().err
    )
    assert not (tmp_path / "world" / "manifest.json").exists()


def test_building_one_zone_keeps_the_others(tmp_path: Path) -> None:
    data = _with_synthetic_dem(tmp_path / "data")
    assert main(["prepare", "--data-dir", str(data)]) == 0
    output = tmp_path / "world"
    assert _build(data, output) == 0
    before = json.loads((output / "manifest.json").read_text())

    (output / "terrain" / "piazza-san-paolo.glb").unlink()
    assert _build(data, output, "--zone", "piazza-san-paolo") == 0
    assert json.loads((output / "manifest.json").read_text()) == before
    assert main(["validate", "--output-dir", str(output)]) == 0


def test_validate_reports_problems(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["validate", "--output-dir", str(tmp_path)]) == EXIT_CONFIG_ERROR
    assert "run `build` first" in capsys.readouterr().err

    shutil.copytree(REPO_ROOT / "public" / "world", tmp_path / "world")
    (tmp_path / "world" / "terrain" / "piazza-del-popolo.glb").write_bytes(b"x")
    assert main(["validate", "--output-dir", str(tmp_path / "world")]) == EXIT_CONFIG_ERROR
    assert "content differs from the manifest" in capsys.readouterr().err
