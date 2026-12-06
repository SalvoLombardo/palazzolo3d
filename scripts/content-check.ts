/**
 * `npm run content:check` (M4.1.3): controlla i contenuti in `content/` e stampa ogni
 * problema come `file:riga: messaggio`, il formato che gli editor e i log della CI
 * trasformano in un link al punto da correggere. Esce con codice 1 se ce n'è almeno uno.
 * La logica è in `scripts/lib/content-check.ts`.
 */
import { join } from 'node:path';

import { LOCALES } from '../src/i18n/locales.ts';
import { checkContent, formatIssue, readContentFiles } from './lib/content-check.ts';

const root = join(import.meta.dirname, '..');
const files = readContentFiles(root);
const issues = checkContent(files, LOCALES);

if (issues.length > 0) {
  for (const issue of issues) console.error(formatIssue(issue));
  console.error(`\n✗ ${String(issues.length)} content problem(s)`);
  process.exit(1);
}
const places = [...files.keys()].filter((path) => path.endsWith('/place.json')).length;
console.log(`✓ content: ${String(files.size)} files, ${String(places)} places, no problems`);
