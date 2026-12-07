/**
 * Verifica i budget di peso sulla build: `npm run check:budgets` (dopo `npm run build`).
 * Esce con codice 1 se un budget è superato. Logica e motivazioni in lib/budgets.ts.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { checkBudgets, type Budgets } from './lib/budgets.ts';

const distDir = 'dist';
const budgets = JSON.parse(readFileSync('budgets.json', 'utf8')) as Budgets;

const files = new Map<string, Uint8Array>();
for (const entry of readdirSync(distDir, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const fullPath = join(entry.parentPath, entry.name);
  // Percorsi con "/" anche su Windows, come negli URL.
  files.set(relative(distDir, fullPath).split(sep).join('/'), readFileSync(fullPath));
}

const report = checkBudgets(files, budgets);

console.log('Page                         JS (gzip)        CSS (gzip)');
for (const page of report.pages) {
  const js = `${page.jsGzipKiB.toFixed(1)}/${page.budget.maxJsGzipKiB} KiB`;
  const css = `${page.cssGzipKiB.toFixed(1)}/${page.budget.maxCssGzipKiB} KiB`;
  console.log(`${page.page.padEnd(28)} ${js.padEnd(16)} ${css}`);
}
console.log('\nJS file                                              Size (gzip)');
for (const chunk of report.chunks) {
  console.log(`${chunk.file.padEnd(52)} ${chunk.gzipKiB.toFixed(1)} KiB`);
}
if (report.zones.length > 0 && budgets.world) {
  const { maxZoneDrawCalls, maxZoneTriangles } = budgets.world;
  console.log('\nWorld zone                        Size          Draw calls   Triangles');
  for (const zone of report.zones) {
    const size = `${(zone.mib * 1024).toFixed(1)} KiB`;
    const calls = `${String(zone.drawCalls)}/${String(maxZoneDrawCalls)}`;
    const triangles = `${String(zone.triangles)}/${String(maxZoneTriangles)}`;
    console.log(`${zone.zone.padEnd(33)} ${size.padEnd(13)} ${calls.padEnd(12)} ${triangles}`);
  }
  const total = report.zones.reduce((sum, zone) => sum + zone.mib, 0);
  console.log(
    `world total: ${total.toFixed(2)}/${budgets.world.maxTotalMiB} MiB ` +
      `(max ${budgets.world.maxZoneMiB} MiB per zone)`,
  );
}
if (budgets.models) {
  const { maxModelMiB, maxModelDrawCalls, maxModelTriangles } = budgets.models;
  console.log('\n3D model                          Size          Draw calls   Triangles');
  for (const model of report.models) {
    const size = `${(model.mib * 1024).toFixed(1)}/${String(maxModelMiB * 1024)} KiB`;
    const calls = `${String(model.drawCalls)}/${String(maxModelDrawCalls)}`;
    const triangles = `${String(model.triangles)}/${String(maxModelTriangles)}`;
    console.log(`${model.file.padEnd(33)} ${size.padEnd(13)} ${calls.padEnd(12)} ${triangles}`);
  }
}
console.log(`\ndist/ total: ${report.totalDistMiB.toFixed(2)}/${budgets.maxTotalDistMiB} MiB`);

if (report.violations.length > 0) {
  console.error('\nBudget violations:');
  for (const violation of report.violations) console.error(`  ✗ ${violation}`);
  process.exit(1);
}
console.log('\n✓ All budgets respected');
