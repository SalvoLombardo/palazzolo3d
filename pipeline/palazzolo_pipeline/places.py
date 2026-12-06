"""Lettura dei luoghi (`content/places/<slug>/place.json`) per la pipeline (M4.3).

Alla pipeline serve una sola informazione dei luoghi: quali edifici OSM sono sostituiti da un
monumento (`monument.osm`). Il motore mette al loro posto il segnaposto procedurale, e in
futuro il modello vero: se restassero anche nel layer degli edifici estrusi, il blocco
dell'edificio OSM coprirebbe il monumento (ADR-0018).

La forma di ogni file si controlla con lo stesso contratto del sito: il JSON Schema
`schemas/place.schema.json`, esportato dallo schema Zod `src/content/schema/place.ts`
(ADR-0004). Le altre regole dei contenuti le verifica `npm run content:check`.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path

from jsonschema import Draft202012Validator

from .world import REPO_ROOT

PLACES_DIR = REPO_ROOT / "content" / "places"
PLACE_SCHEMA_PATH = REPO_ROOT / "schemas" / "place.schema.json"


class PlacesError(ValueError):
    """Un `place.json` non è leggibile o non rispetta lo schema."""


@cache
def _validator() -> Draft202012Validator:
    schema = json.loads(PLACE_SCHEMA_PATH.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def monument_buildings(places_dir: Path = PLACES_DIR) -> dict[str, str]:
    """Edifici OSM sostituiti da un monumento: elemento OSM → slug del luogo.

    Una cartella senza luoghi (o che non esiste) dà un dizionario vuoto: i test della pipeline
    e un mondo ancora senza contenuti non hanno monumenti.
    """
    replaced: dict[str, str] = {}
    for path in sorted(places_dir.glob("*/place.json")):
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise PlacesError(f"cannot read {path}: {error}") from error
        errors = sorted(_validator().iter_errors(raw), key=lambda error: list(error.path))
        if errors:
            details = "; ".join(
                f"{'.'.join(str(part) for part in error.path) or '(root)'}: {error.message}"
                for error in errors
            )
            raise PlacesError(f"{path} does not match schemas/place.schema.json: {details}")
        osm = raw.get("monument", {}).get("osm")
        if osm is None:
            continue
        if osm in replaced:
            raise PlacesError(f"{osm} is the monument of both {replaced[osm]} and {raw['slug']}")
        replaced[osm] = raw["slug"]
    return replaced
