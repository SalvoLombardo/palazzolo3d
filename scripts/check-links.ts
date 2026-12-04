/**
 * Controlla i link interni di tutti i file Markdown versionati: `npm run check:links`.
 * Si usano i file tracciati da Git (`git ls-files`), così cartelle come node_modules o
 * pipeline/.venv, che contengono documentazione di terzi, sono escluse automaticamente.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import { findBrokenLinks } from './lib/markdown-links.ts';

const tracked = execFileSync('git', ['ls-files', '*.md'], { encoding: 'utf8' })
  .split('\n')
  .filter((path) => path !== '');

const markdownFiles = new Map(tracked.map((path) => [path, readFileSync(path, 'utf8')]));
const broken = findBrokenLinks({ markdownFiles, exists: existsSync });

if (broken.length > 0) {
  console.error(`Broken internal links (${broken.length}):`);
  for (const line of broken) console.error(`  ✗ ${line}`);
  process.exit(1);
}
console.log(`✓ ${markdownFiles.size} Markdown files, no broken internal links`);
