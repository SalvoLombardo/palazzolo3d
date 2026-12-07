/**
 * I testi dei luoghi (`content/places/<slug>/<lingua>.md`) letti **in build** (M4.5.2): titolo
 * del luogo e nomi dei punti di interesse per l'elenco dei luoghi e dei POI della pagina
 * Esplora.
 *
 * Solo per il codice che gira in build (pagine Astro) e per i test: importarlo dal viewer
 * porterebbe nel browser il parser YAML e i testi di tutte le lingue. Il frontmatter si
 * convalida con lo stesso schema di `content:check` (`PlaceTextSchema`): un testo rotto ferma
 * la build invece di produrre una pagina incompleta.
 */
import { parse } from 'yaml';

import { PlaceTextSchema, type PlaceText } from './schema/placeText.ts';

/** Il frontmatter: fra un `---` iniziale e il `---` che lo chiude (come in `content:check`). */
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** Il frontmatter di un testo, convalidato. Lancia un errore se manca o non è valido. */
export function parsePlaceText(source: string): PlaceText {
  const match = FRONTMATTER.exec(source);
  if (match === null) throw new Error('A place text must start with a frontmatter block');
  return PlaceTextSchema.parse(parse(match[1] ?? ''));
}

// `?raw`: il contenuto del file come stringa. `eager`: letto in build, nessun import dinamico.
const sources = import.meta.glob<string>('../../content/places/*/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** I testi di un luogo in una lingua. Lancia un errore se il file non esiste. */
export function placeText(slug: string, locale: string): PlaceText {
  const source = sources[`../../content/places/${slug}/${locale}.md`];
  if (source === undefined) throw new Error(`Missing text content/places/${slug}/${locale}.md`);
  return parsePlaceText(source);
}
