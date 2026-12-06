"""Interfaccia a riga di comando della pipeline.

Comandi (docs/data-pipeline.md):
- `fetch`: scarica le fonti (DEM, OSM) e ne verifica i checksum (M2.2.2);
- `prepare`: raster di lavoro per zona (M2.3.1);
- `extract-osm`: GeoJSON di edifici e strade dallo snapshot OSM, sotto ODbL (M3.1.2);
- `build`: GLB di terreno, edifici e strade e manifest del mondo in `public/world/` (M2.3.3,
  M3); gli edifici sostituiti da un monumento dei luoghi restano fuori (M4.3);
- `validate`: verifica manifest e file generati (M2.3.3).

Si usa `argparse` della libreria standard: per pochi comandi non serve una dipendenza.
"""

from __future__ import annotations

import argparse
import sys
import time
from collections.abc import Callable, Sequence
from pathlib import Path

from palazzolo_pipeline import __version__
from palazzolo_pipeline.building_layer import (
    BuildingFootprint,
    BuildingLayerError,
    build_zone_buildings,
    load_footprints,
    zone_footprints,
)
from palazzolo_pipeline.compression import CompressionError, Compressor, meshopt_compress
from palazzolo_pipeline.config import ConfigError, PipelineConfig, SourceConfig, load_config
from palazzolo_pipeline.manifest import (
    MANIFEST_NAME,
    ManifestError,
    PublishedLayer,
    build_manifest,
    load_manifest,
    output_problems,
    write_manifest,
    zone_entry,
)
from palazzolo_pipeline.osm_export import export_odbl
from palazzolo_pipeline.places import PLACES_DIR, PlacesError, monument_buildings
from palazzolo_pipeline.roads import Road, RoadLayerError, build_zone_roads, load_roads, zone_roads
from palazzolo_pipeline.sources.coverage import uncovered_points
from palazzolo_pipeline.sources.fetch import (
    Downloader,
    FetchError,
    fetch_file,
    fetch_source,
    http_download,
    read_lock,
    with_retries,
    write_lock,
)
from palazzolo_pipeline.sources.overpass import (
    OsmError,
    aoi_bbox,
    build_query,
    normalize_snapshot,
    parse_osm,
    query_url,
)
from palazzolo_pipeline.terrain.build import build_zone_terrain
from palazzolo_pipeline.terrain.mesh import MeshError
from palazzolo_pipeline.terrain.raster import RasterError, sample_dem, write_raster, zone_grid
from palazzolo_pipeline.world import REPO_ROOT, World, WorldError, Zone, load_world

DEFAULT_CONFIG = Path(__file__).resolve().parent.parent / "config" / "palazzolo.toml"
DEFAULT_WORLD = REPO_ROOT / "content" / "world.json"
DATA_DIR = Path(__file__).resolve().parent.parent / "data"
#: Dove vanno GLB e manifest: dentro il sito, che li pubblica così come sono.
OUTPUT_DIR = REPO_ROOT / "public" / "world"
#: GeoJSON derivati da OSM: versionati, sotto ODbL (docs/data-pipeline.md).
ODBL_DIR = Path(__file__).resolve().parent.parent / "output" / "odbl"

# Codici di uscita: 0 successo, 1 errore di dati/configurazione, 2 uso errato (argparse).
EXIT_OK = 0
EXIT_CONFIG_ERROR = 1


def build_parser() -> argparse.ArgumentParser:
    """Costruisce il parser degli argomenti (separato da `main` per poterlo testare)."""
    parser = argparse.ArgumentParser(
        prog="palazzolo-pipeline",
        description="Build the 3D world data of Palazzolo Acreide from DEM and OpenStreetMap.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument(
        "--config",
        type=Path,
        default=DEFAULT_CONFIG,
        help="path to the TOML configuration (default: config/palazzolo.toml)",
    )
    parser.add_argument(
        "--world",
        type=Path,
        default=DEFAULT_WORLD,
        help="path to the world file with origin, area and zones (default: content/world.json)",
    )

    commands = parser.add_subparsers(dest="command", required=True, metavar="COMMAND")
    fetch = commands.add_parser("fetch", help="download sources and verify checksums")
    fetch.add_argument(
        "--update-lock",
        action="store_true",
        help="accept changed sources and rewrite their checksums in data/manifest.lock.json",
    )
    fetch.add_argument(
        "--data-dir",
        type=Path,
        default=DATA_DIR,
        help="where to put raw files and the lock (default: pipeline/data)",
    )
    prepare = commands.add_parser(
        "prepare", help="reproject and clip the DEM into one working raster per zone"
    )
    prepare.add_argument("--zone", help="prepare only this zone (default: all zones)")
    prepare.add_argument(
        "--data-dir",
        type=Path,
        default=DATA_DIR,
        help="where raw files are and working rasters go (default: pipeline/data)",
    )
    extract = commands.add_parser(
        "extract-osm", help="write the buildings and roads of the OSM snapshot as ODbL GeoJSON"
    )
    extract.add_argument(
        "--data-dir",
        type=Path,
        default=DATA_DIR,
        help="where the OSM snapshot is (default: pipeline/data)",
    )
    extract.add_argument(
        "--output-dir",
        type=Path,
        default=ODBL_DIR,
        help="where the GeoJSON files go (default: pipeline/output/odbl)",
    )
    build = commands.add_parser(
        "build", help="generate the terrain GLB of each zone and the world manifest"
    )
    build.add_argument(
        "--zone", help="build only this zone, keeping the others in the manifest (default: all)"
    )
    build.add_argument(
        "--data-dir",
        type=Path,
        default=DATA_DIR,
        help="where the working rasters and the lock are (default: pipeline/data)",
    )
    build.add_argument(
        "--output-dir",
        type=Path,
        default=OUTPUT_DIR,
        help="where GLB files and manifest.json go (default: public/world)",
    )
    build.add_argument(
        "--odbl-dir",
        type=Path,
        default=ODBL_DIR,
        help="where the GeoJSON files from `extract-osm` are (default: pipeline/output/odbl)",
    )
    build.add_argument(
        "--places-dir",
        type=Path,
        default=PLACES_DIR,
        help="where the places are, to leave out the buildings their monuments replace "
        "(default: content/places)",
    )
    validate = commands.add_parser(
        "validate", help="check the world manifest against its schema and the generated files"
    )
    validate.add_argument(
        "--output-dir",
        type=Path,
        default=OUTPUT_DIR,
        help="where GLB files and manifest.json are (default: public/world)",
    )
    return parser


def main(
    argv: Sequence[str] | None = None,
    *,
    download: Downloader = http_download,
    sleep: Callable[[float], None] = time.sleep,
    compress: Compressor = meshopt_compress,
) -> int:
    """Punto di ingresso. Restituisce il codice di uscita invece di chiamare `sys.exit`.

    `download` e `sleep` si possono sostituire nei test: nessun test scarica davvero dalla
    rete né aspetta i secondi dei nuovi tentativi. Anche `compress` (la compressione meshopt
    con Node) si può sostituire, per i test che non riguardano la compressione.
    """
    args = build_parser().parse_args(argv)

    try:
        config = load_config(args.config)
        world = load_world(args.world)
        if args.command in ("build", "prepare") and args.zone is not None:
            world.zone(args.zone)  # fallisce subito se la zona non esiste
    except (ConfigError, WorldError) as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR

    if args.command == "fetch":
        missing = uncovered_points(world.aoi, config.sources)
        if missing:
            easting, northing = missing[0]
            print(
                f"error: the configured sources do not cover the area of interest "
                f"(e.g. E {easting:.0f}, N {northing:.0f}, EPSG:32633)",
                file=sys.stderr,
            )
            return EXIT_CONFIG_ERROR
        return _fetch(config, world, args.data_dir, args.update_lock, download, sleep)

    if args.command == "prepare":
        zones = world.zones if args.zone is None else (world.zone(args.zone),)
        return _prepare(config.sources, zones, args.data_dir)

    if args.command == "extract-osm":
        return _extract_osm(config, args.data_dir, args.output_dir)

    if args.command == "build":
        zones = world.zones if args.zone is None else (world.zone(args.zone),)
        return _build(
            world,
            config,
            zones,
            args.data_dir,
            args.output_dir,
            args.odbl_dir,
            args.places_dir,
            compress,
        )

    return _validate(world, args.output_dir)


def _fetch(
    config: PipelineConfig,
    world: World,
    data_dir: Path,
    update_lock: bool,
    download: Downloader,
    sleep: Callable[[float], None],
) -> int:
    lock_path = data_dir / "manifest.lock.json"
    lock = read_lock(lock_path)
    raw_dir = data_dir / "raw"
    try:
        for source in config.sources:
            path, outcome = fetch_source(
                source, raw_dir, lock, download=download, update_lock=update_lock
            )
            print(f"{source.id}: {outcome} ({path.name})")
        if config.osm is not None:
            # Snapshot OSM: la query (e quindi l'URL nel lock) dipende dall'area di interesse e
            # dalla data; la risposta si normalizza prima del checksum (sources/overpass.py).
            query = build_query(aoi_bbox(world.aoi, config.crs), config.osm.date)
            path, outcome = fetch_file(
                config.osm.id,
                query_url(config.osm.endpoint, query),
                raw_dir / config.osm.filename,
                lock,
                download=with_retries(download, sleep=sleep),
                update_lock=update_lock,
                normalize=normalize_snapshot,
            )
            print(f"{config.osm.id}: {outcome} ({path.name})")
    except FetchError as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    finally:
        # Anche se una fonte fallisce, le voci già fissate dalle precedenti restano nel lock.
        write_lock(lock_path, lock)
    return EXIT_OK


def _extract_osm(config: PipelineConfig, data_dir: Path, output_dir: Path) -> int:
    if config.osm is None:
        print("error: no [osm] section in the configuration", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    snapshot = data_dir / "raw" / config.osm.filename
    if not snapshot.exists():
        print(f"error: missing {snapshot.name}: run `fetch` first", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    try:
        data = parse_osm(snapshot.read_bytes())
    except OsmError as error:
        print(f"error: {snapshot.name}: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    report = export_odbl(data, output_dir, date=config.osm.date, attribution=config.osm.attribution)
    # Gli scarti non sono errori: un edificio disegnato male in OSM non deve fermare la
    # pipeline, ma va visto (e semmai corretto su OSM).
    for reason in report.skipped:
        print(f"warning: skipped {reason}", file=sys.stderr)
    print(
        f"{config.osm.id}: {report.buildings} buildings ({len(report.repaired)} repaired), "
        f"{report.roads} roads → {output_dir} ({len(report.skipped)} skipped)"
    )
    return EXIT_OK


def _prepare(sources: tuple[SourceConfig, ...], zones: tuple[Zone, ...], data_dir: Path) -> int:
    dem_files = [data_dir / "raw" / source.filename for source in sources if source.kind == "dem"]
    missing = [path.name for path in dem_files if not path.exists()]
    if missing:
        print(f"error: missing {', '.join(missing)}: run `fetch` first", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    try:
        for zone in zones:
            grid = zone_grid(zone.bounds)
            output = data_dir / "work" / "terrain" / f"{zone.id}.tif"
            write_raster(output, sample_dem(dem_files, grid), grid)
            print(f"{zone.id}: {grid.width}x{grid.height} nodes -> {output.name}")
    except RasterError as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    return EXIT_OK


def _build(
    world: World,
    config: PipelineConfig,
    zones: tuple[Zone, ...],
    data_dir: Path,
    output_dir: Path,
    odbl_dir: Path,
    places_dir: Path,
    compress: Compressor,
) -> int:
    sources = config.sources
    lock = read_lock(data_dir / "manifest.lock.json")
    locked_ids = [source.id for source in sources] + ([config.osm.id] if config.osm else [])
    unlocked = [source_id for source_id in locked_ids if source_id not in lock]
    if unlocked:
        print(f"error: {', '.join(unlocked)} not in the lock: run `fetch` first", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    rasters = {zone.id: data_dir / "work" / "terrain" / f"{zone.id}.tif" for zone in zones}
    missing = [path.name for path in rasters.values() if not path.exists()]
    if missing:
        print(f"error: missing {', '.join(missing)}: run `prepare` first", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    # Edifici (M3.3) e strade (M3.5): solo se la configurazione chiede i dati OSM; allora i
    # GeoJSON di `extract-osm` servono.
    footprints: list[BuildingFootprint] = []
    roads: list[Road] = []
    if config.osm is not None:
        missing_osm = [
            name
            for name in ("buildings.geojson", "roads.geojson")
            if not (odbl_dir / name).exists()
        ]
        if missing_osm:
            print(
                f"error: missing {', '.join(missing_osm)}: run `extract-osm` first",
                file=sys.stderr,
            )
            return EXIT_CONFIG_ERROR
        try:
            footprints = load_footprints(odbl_dir / "buildings.geojson")
            roads = load_roads(odbl_dir / "roads.geojson")
            replaced = monument_buildings(places_dir)
        except (BuildingLayerError, RoadLayerError, PlacesError) as error:
            print(f"error: {error}", file=sys.stderr)
            return EXIT_CONFIG_ERROR
        # Gli edifici che un monumento sostituisce (M4.3, ADR-0018) non vanno estrusi: il
        # blocco coprirebbe il segnaposto. Un riferimento che non trova l'edificio è un errore
        # dei contenuti (o un estratto OSM vecchio): meglio fermarsi che lasciare un doppione.
        known = {building.osm_id for building in footprints}
        stale = [f"{osm} ({slug})" for osm, slug in replaced.items() if osm not in known]
        if stale:
            print(
                f"error: monument buildings not in buildings.geojson: {', '.join(stale)}",
                file=sys.stderr,
            )
            return EXIT_CONFIG_ERROR
        footprints = [building for building in footprints if building.osm_id not in replaced]
        if replaced:
            print(f"{len(replaced)} buildings replaced by monuments: {', '.join(replaced)}")

    manifest_path = output_dir / MANIFEST_NAME
    entries: dict[str, dict[str, object]] = {}
    try:
        if len(zones) < len(world.zones) and manifest_path.exists():
            # Ricostruendo una sola zona, le altre restano come erano (se esistono ancora).
            world_ids = {zone.id for zone in world.zones}
            entries = {
                zone["id"]: zone
                for zone in load_manifest(manifest_path)["zones"]
                if zone["id"] in world_ids
            }
        for zone in zones:
            mesh, data = build_zone_terrain(rasters[zone.id], zone.id, world.origin)
            file = f"terrain/{zone.id}.glb"
            _write(output_dir / file, data)
            skirts = len(mesh.triangles) - mesh.surface_triangles
            print(
                f"{zone.id}: {mesh.surface_triangles} triangles + {skirts} skirt, "
                f"max error {mesh.max_error:.2f} m -> {file} ({len(data)} bytes)"
            )
            in_zone = zone_footprints(footprints, zone.bounds)
            near_roads = zone_roads(roads, zone.bounds)
            layers: dict[str, PublishedLayer] = {}
            for name, built, count in (
                (
                    "buildings",
                    build_zone_buildings(in_zone, rasters[zone.id], zone.id, world.origin),
                    f"{len(in_zone)} buildings",
                ),
                (
                    "roads",
                    build_zone_roads(near_roads, mesh, zone.id, world.origin),
                    f"{len(near_roads)} roads",
                ),
            ):
                layer_file = f"{name}/{zone.id}.glb"
                if built is None:
                    # Una zona senza edifici o strade non ha il file: niente residui.
                    (output_dir / layer_file).unlink(missing_ok=True)
                    continue
                # Compressione meshopt (M3.4): l'impronta del manifest è quella del file finale.
                layer_data = compress(built.data)
                _write(output_dir / layer_file, layer_data)
                layers[name] = PublishedLayer(
                    layer_file, layer_data, built.triangles, built.positions
                )
                print(
                    f"{zone.id}: {count}, {built.triangles} triangles -> {layer_file} "
                    f"({len(built.data)} -> {len(layer_data)} bytes, meshopt)"
                )
            entries[zone.id] = zone_entry(zone.id, mesh, file, data, layers)
        manifest = build_manifest(
            world,
            list(entries.values()),
            [
                {
                    "id": source.id,
                    "license": source.license,
                    "attribution": source.attribution,
                    "sha256": lock[source.id].sha256,
                }
                for source in sources
            ]
            + (
                [
                    {
                        "id": config.osm.id,
                        "license": config.osm.license,
                        "attribution": config.osm.attribution,
                        "sha256": lock[config.osm.id].sha256,
                    }
                ]
                if config.osm is not None
                else []
            ),
        )
        write_manifest(manifest_path, manifest)
    except (RasterError, MeshError, ManifestError, CompressionError) as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    print(f"{MANIFEST_NAME}: {len(manifest['zones'])} zones")
    return EXIT_OK


def _write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _validate(world: World, output_dir: Path) -> int:
    try:
        manifest = load_manifest(output_dir / MANIFEST_NAME)
    except ManifestError as error:
        print(f"error: {error}", file=sys.stderr)
        return EXIT_CONFIG_ERROR
    problems = output_problems(manifest, world, output_dir)
    for problem in problems:
        print(f"error: {problem}", file=sys.stderr)
    if problems:
        return EXIT_CONFIG_ERROR
    print(f"{MANIFEST_NAME}: valid, {len(manifest['zones'])} zones, files match")
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
