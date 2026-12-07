/**
 * Ottimizza e valida i modelli esportati da Blender: `npm run assets:build` (M4.4.3).
 *
 * Legge ogni `<assetId>.glb` di `assets-src/exports/` (l'export di
 * `blender/scripts/export_monument.py`), lo passa a `lib/optimize-model.ts` e scrive il
 * risultato in `public/models/`, dove il manifest generato in build lo trova e il motore lo
 * mostra al posto del segnaposto (docs/asset-pipeline.md). Un modello che non rispetta le
 * regole non viene scritto, e il comando esce con codice 1 dopo aver elencato cosa correggere:
 * il file già pubblicato, se c'è, resta com'era.
 *
 * Le texture si codificano in KTX2 con Docker (`lib/ktx.ts`), solo se il modello ne ha.
 *
 *   npm run assets:build [-- --input <cartella> --output <cartella>]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { assetIdOf } from './lib/asset-manifest.ts';
import type { Budgets } from './lib/budgets.ts';
import { dockerTextureEncoder } from './lib/ktx.ts';
import { ModelBuildError, optimizeModel } from './lib/optimize-model.ts';

const { values } = parseArgs({
  options: {
    input: { type: 'string', default: 'assets-src/exports' },
    output: { type: 'string', default: 'public/models' },
  },
});
const { input, output } = values;

const budgets = JSON.parse(readFileSync('budgets.json', 'utf8')) as Budgets;
if (budgets.models === undefined) throw new Error('budgets.json has no "models" section');
const limits = budgets.models;

const names = existsSync(input)
  ? readdirSync(input)
      .filter((name) => name.endsWith('.glb'))
      .sort()
  : [];
if (names.length === 0) {
  console.log(`No exported models in ${input}/: nothing to do.`);
  process.exit(0);
}

const encodeTexture = dockerTextureEncoder();
let failed = 0;
mkdirSync(output, { recursive: true });
for (const name of names) {
  const assetId = assetIdOf(name);
  if (assetId === undefined) {
    console.error(
      `✗ ${name}: name it <assetId>.glb in kebab-case, like the content (san-paolo.glb)`,
    );
    failed += 1;
    continue;
  }
  try {
    const model = await optimizeModel(readFileSync(join(input, name)), limits, encodeTexture);
    writeFileSync(join(output, name), model.glb);
    const textures = model.textures.map(({ use, size }) => `${use} ${size}`).join(', ') || 'none';
    console.log(
      `✓ ${assetId}: ${(model.glb.byteLength / 1024).toFixed(1)} KiB, ` +
        `${model.drawCalls}/${limits.maxModelDrawCalls} draw calls, ` +
        `${model.triangles}/${limits.maxModelTriangles} triangles, ` +
        `${model.materials} materials, textures: ${textures}`,
    );
    for (const warning of model.warnings) console.log(`  ⚠ ${warning}`);
  } catch (error) {
    if (!(error instanceof ModelBuildError)) throw error;
    failed += 1;
    console.error(`✗ ${assetId}: fix it in Blender and export again`);
    for (const problem of error.problems) console.error(`  - ${problem}`);
  }
}

if (failed > 0) {
  console.error(`\n${failed} of ${names.length} models not written (docs/asset-pipeline.md).`);
  process.exit(1);
}
