import { z } from 'astro/zod';

import { PlaceSchema } from '../../src/content/schema/place.ts';
import { PlaceTextSchema } from '../../src/content/schema/placeText.ts';
import { WorldSchema } from '../../src/content/schema/world.ts';
import { WorldManifestSchema } from '../../src/content/schema/worldManifest.ts';

/**
 * JSON Schema esportati dagli schemi Zod (ADR-0004), per la pipeline Python e per gli
 * editor. Chiave = nome del file in `schemas/`.
 *
 * `io: 'input'` descrive i dati come si scrivono nei file (prima di eventuali
 * trasformazioni di Zod), cioè ciò che la pipeline legge e scrive.
 */
const SCHEMAS = {
  'world.schema.json': WorldSchema,
  'world-manifest.schema.json': WorldManifestSchema,
  'place.schema.json': PlaceSchema,
  // Frontmatter dei testi: per il completamento negli editor che leggono i JSON Schema anche
  // per il YAML.
  'place-text.schema.json': PlaceTextSchema,
} as const;

export function exportedSchemas(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(SCHEMAS).map(([file, schema]) => [
      file,
      `${JSON.stringify(z.toJSONSchema(schema, { io: 'input' }), null, 2)}\n`,
    ]),
  );
}
