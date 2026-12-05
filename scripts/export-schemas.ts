/**
 * Scrive in `schemas/` i JSON Schema ricavati dagli schemi Zod (`npm run schema:export`).
 * I file sono versionati: un test (`scripts/lib/schemas.test.ts`) fallisce se non sono
 * aggiornati, così la pipeline Python non legge mai un contratto vecchio.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { exportedSchemas } from './lib/schemas.ts';

const outputDir = join(import.meta.dirname, '..', 'schemas');
mkdirSync(outputDir, { recursive: true });
for (const [file, content] of Object.entries(exportedSchemas())) {
  writeFileSync(join(outputDir, file), content);
  console.log(`✓ schemas/${file}`);
}
