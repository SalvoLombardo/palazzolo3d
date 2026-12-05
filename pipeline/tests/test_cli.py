"""Test dell'interfaccia a riga di comando."""

from __future__ import annotations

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


@pytest.mark.parametrize("command", ["fetch", "build", "validate"])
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
