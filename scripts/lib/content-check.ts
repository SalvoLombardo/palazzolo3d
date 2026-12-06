/**
 * Controllo dei contenuti (`npm run content:check`, M4.1.3, ADR-0004, ADR-0017).
 *
 * Legge `content/` e restituisce ogni problema con **file e riga**, perché chi scrive i
 * contenuti non è chi scrive il codice e deve poter correggere senza leggere uno stack trace.
 * Controlla:
 *
 * - la **forma** di ogni file, con gli schemi Zod (`world.json`, `place.json`, frontmatter
 *   dei testi);
 * - i **riferimenti** tra file: la zona del luogo esiste, luogo e monumento stanno dentro la
 *   zona, ordine e modello non sono usati due volte, la cartella si chiama come lo `slug`;
 * - le **traduzioni**: un testo per ogni lingua del sito, con il nome di ogni punto di
 *   interesse e le stesse immagini;
 * - le **immagini**: il file esiste e ha il testo alternativo (lo impone lo schema);
 * - il **Markdown**: niente HTML grezzo né link pericolosi (`markdown-safety.ts`).
 *
 * La logica lavora su un elenco di file in memoria (percorso → testo): i test la provano con
 * fixture modificate un file alla volta, senza scrivere su disco.
 *
 * Le righe si ricavano con la libreria `yaml`: JSON è un sottoinsieme di YAML 1.2, quindi lo
 * stesso parser dà la posizione di ogni chiave di `place.json` e del frontmatter. Il percorso
 * di un errore di Zod (`bookmarks[0].target`) diventa così una riga.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import type { z } from 'astro/zod';
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Document } from 'yaml';

import { PlaceSchema, type Place } from '../../src/content/schema/place.ts';
import { PlaceTextSchema, type PlaceText } from '../../src/content/schema/placeText.ts';
import { WorldSchema, worldRuleViolations, type Zone } from '../../src/content/schema/world.ts';
import type { UtmPoint } from '../../src/content/schema/common.ts';
import { findUnsafeMarkdown } from './markdown-safety.ts';

export interface ContentIssue {
  /** Percorso dalla radice del repository, con `/`. */
  readonly file: string;
  /** Riga da 1; 1 anche per i problemi del file intero (per esempio un file che manca). */
  readonly line: number;
  readonly message: string;
}

/**
 * I file dei contenuti: percorso (dalla radice del repository, con `/`) → testo. Per i file
 * non di testo (immagini) conta solo che ci siano: il testo è vuoto.
 */
export type ContentFiles = ReadonlyMap<string, string>;

const TEXT_EXTENSIONS = ['.json', '.md'];

/** Legge da disco la cartella dei contenuti. `root` è la radice del repository. */
export function readContentFiles(root: string, contentDir = 'content'): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      const key = relative(root, path).split(sep).join('/');
      const isText = TEXT_EXTENSIONS.some((extension) => name.endsWith(extension));
      files.set(key, isText ? readFileSync(path, 'utf8') : '');
    }
  };
  walk(join(root, contentDir));
  return files;
}

export function formatIssue(issue: ContentIssue): string {
  return `${issue.file}:${String(issue.line)}: ${issue.message}`;
}

/** Documento YAML con le righe: per tradurre un percorso di campo in un numero di riga. */
interface Located {
  readonly doc: Document;
  readonly lines: LineCounter;
  /** Righe prima del testo analizzato (il `---` d'apertura del frontmatter). */
  readonly lineOffset: number;
}

function locate(text: string, lineOffset = 0): Located {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines });
  return { doc, lines, lineOffset };
}

type Path = readonly PropertyKey[];

/** Offset del nodo, se ne ha uno (i nodi di `yaml` portano `range: [inizio, fine, …]`). */
const startOf = (node: unknown): number | undefined =>
  (node as { range?: readonly number[] } | null | undefined)?.range?.[0];

/**
 * Riga del campo indicato da `path`: la riga della sua **chiave** (o dell'elemento, in un
 * elenco), quella che chi scrive cerca con gli occhi. Se il campo manca (un campo
 * obbligatorio assente) si risale al primo antenato presente.
 */
function lineOf(located: Located, path: Path): number {
  const { doc, lines, lineOffset } = located;
  const keys = path.map((part) => (typeof part === 'number' ? part : String(part)));
  for (let depth = keys.length; depth > 0; depth -= 1) {
    const parent: unknown = depth === 1 ? doc.contents : doc.getIn(keys.slice(0, depth - 1), true);
    const last = keys[depth - 1];
    let offset: number | undefined;
    if (isMap(parent)) {
      const pair = parent.items.find((item) => isScalar(item.key) && item.key.value === last);
      offset = startOf(pair?.key);
    } else if (isSeq(parent) && typeof last === 'number') {
      offset = startOf(parent.items[last]);
    }
    if (offset !== undefined) return lines.linePos(offset).line + lineOffset;
  }
  const root = startOf(doc.contents);
  return (root === undefined ? 1 : lines.linePos(root).line) + lineOffset;
}

/** `bookmarks[0].target` da `['bookmarks', 0, 'target']`. */
function pathLabel(path: Path): string {
  return path.reduce<string>((label, part) => {
    if (typeof part === 'number') return `${label}[${String(part)}]`;
    return label === '' ? String(part) : `${label}.${String(part)}`;
  }, '');
}

/** Problemi di Zod, ciascuno alla riga del suo campo. */
function schemaIssues(file: string, error: z.ZodError, located: Located): ContentIssue[] {
  return error.issues.flatMap((issue) => {
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({
        file,
        line: lineOf(located, [...issue.path, key]),
        message: `${pathLabel([...issue.path, key])}: unknown field`,
      }));
    }
    const label = pathLabel(issue.path);
    return [
      {
        file,
        line: lineOf(located, issue.path),
        message: label === '' ? issue.message : `${label}: ${issue.message}`,
      },
    ];
  });
}

/** Riga di un errore di sintassi di `JSON.parse` (V8 indica la posizione nel messaggio). */
function jsonErrorLine(text: string, error: unknown): number {
  const message = error instanceof Error ? error.message : '';
  const line = /\(line (\d+)/.exec(message)?.[1];
  if (line !== undefined) return Number(line);
  const position = /position (\d+)/.exec(message)?.[1];
  if (position === undefined) return 1;
  return text.slice(0, Number(position)).split('\n').length;
}

/** JSON letto e convalidato, oppure i problemi trovati. */
function parseJsonFile<T>(
  file: string,
  text: string,
  schema: z.ZodType<T>,
  issues: ContentIssue[],
): T | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    issues.push({ file, line: jsonErrorLine(text, error), message: `invalid JSON: ${reason}` });
    return undefined;
  }
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  issues.push(...schemaIssues(file, result.error, locate(text)));
  return undefined;
}

interface ParsedText {
  readonly text: PlaceText;
  readonly located: Located;
}

/**
 * Frontmatter e corpo di un testo: il file deve iniziare con `---` e il frontmatter
 * chiudersi con un altro `---`.
 */
function parseTextFile(
  file: string,
  source: string,
  issues: ContentIssue[],
): ParsedText | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  if (match === null) {
    issues.push({
      file,
      line: 1,
      message: 'must start with a frontmatter block between two "---" lines',
    });
    return undefined;
  }
  const frontmatter = match[1] ?? '';
  const bodyStartLine = match[0].split('\n').length;
  const body = source.slice(match[0].length);
  for (const problem of findUnsafeMarkdown(body)) {
    issues.push({ file, line: problem.line + bodyStartLine - 1, message: problem.message });
  }

  const located = locate(frontmatter, 1);
  const yamlError = located.doc.errors[0];
  if (yamlError !== undefined) {
    const line = located.lines.linePos(yamlError.pos[0]).line + 1;
    issues.push({ file, line, message: `invalid YAML: ${yamlError.message.split('\n')[0] ?? ''}` });
    return undefined;
  }
  const result = PlaceTextSchema.safeParse(located.doc.toJS());
  if (!result.success) {
    issues.push(...schemaIssues(file, result.error, located));
    return undefined;
  }
  return { text: result.data, located };
}

const inside = (point: UtmPoint, zone: Zone): boolean =>
  point.easting >= zone.bounds.minEasting &&
  point.easting <= zone.bounds.maxEasting &&
  point.northing >= zone.bounds.minNorthing &&
  point.northing <= zone.bounds.maxNorthing;

interface CheckedPlace {
  readonly dir: string;
  readonly file: string;
  readonly place: Place;
  readonly located: Located;
}

/** Regole del luogo che dipendono da altri file: cartella, zona, posizione. */
function checkPlaceReferences(
  checked: CheckedPlace,
  zones: readonly Zone[] | undefined,
  issues: ContentIssue[],
): void {
  const { dir, file, place, located } = checked;
  const folder = dir.split('/').at(-1);
  if (place.slug !== folder) {
    issues.push({
      file,
      line: lineOf(located, ['slug']),
      message: `slug "${place.slug}" must match the folder name "${folder ?? ''}"`,
    });
  }
  if (zones === undefined) return; // world.json non valido: già segnalato
  const zone = zones.find((candidate) => candidate.id === place.zone);
  if (zone === undefined) {
    issues.push({
      file,
      line: lineOf(located, ['zone']),
      message: `zone "${place.zone}" does not exist in content/world.json`,
    });
    return;
  }
  if (!inside(place.location, zone)) {
    issues.push({
      file,
      line: lineOf(located, ['location']),
      message: `location must lie inside zone "${zone.id}"`,
    });
  }
  if (place.monument !== undefined && !inside(place.monument.anchor, zone)) {
    issues.push({
      file,
      line: lineOf(located, ['monument', 'anchor']),
      message: `monument.anchor must lie inside zone "${zone.id}"`,
    });
  }
}

/** Valori che due luoghi non possono condividere: l'ordine di visita e il modello 3D. */
function checkUniqueAcrossPlaces(places: readonly CheckedPlace[], issues: ContentIssue[]): void {
  const orders = new Map<number, string>();
  const assets = new Map<string, string>();
  for (const { file, place, located } of places) {
    const sameOrder = orders.get(place.order);
    if (sameOrder !== undefined) {
      issues.push({
        file,
        line: lineOf(located, ['order']),
        message: `order ${String(place.order)} is already used by "${sameOrder}"`,
      });
    } else {
      orders.set(place.order, place.slug);
    }
    const assetId = place.monument?.assetId;
    if (assetId === undefined) continue;
    const sameAsset = assets.get(assetId);
    if (sameAsset !== undefined) {
      issues.push({
        file,
        line: lineOf(located, ['monument', 'assetId']),
        message: `assetId "${assetId}" is already used by "${sameAsset}"`,
      });
    } else {
      assets.set(assetId, place.slug);
    }
  }
}

/** Testi di un luogo: uno per lingua, coerenti con `place.json` e tra loro. */
function checkTexts(
  dir: string,
  place: Place | undefined,
  files: ContentFiles,
  locales: readonly string[],
  issues: ContentIssue[],
): void {
  let referenceImages: { locale: string; files: string } | undefined;
  for (const locale of locales) {
    const file = `${dir}/${locale}.md`;
    const source = files.get(file);
    if (source === undefined) {
      issues.push({ file, line: 1, message: `missing translation (${locale})` });
      continue;
    }
    const parsed = parseTextFile(file, source, issues);
    if (parsed === undefined) continue;
    const { text, located } = parsed;

    for (const [index, image] of (text.images ?? []).entries()) {
      if (!files.has(`${dir}/images/${image.file}`)) {
        issues.push({
          file,
          line: lineOf(located, ['images', index, 'file']),
          message: `image "${image.file}" not found in ${dir}/images/`,
        });
      }
    }
    // Le immagini sono le stesse in ogni lingua: cambia solo il testo alternativo.
    const imageFiles = (text.images ?? []).map((image) => image.file).join(', ');
    if (referenceImages === undefined) {
      referenceImages = { locale, files: imageFiles };
    } else if (imageFiles !== referenceImages.files) {
      issues.push({
        file,
        line: lineOf(located, ['images']),
        message: `images must be the same as in ${referenceImages.locale}.md (${referenceImages.files || 'none'})`,
      });
    }

    if (place === undefined) continue; // place.json non valido: già segnalato
    const poiTexts = text.pois ?? {};
    for (const poi of place.pois) {
      if (!Object.hasOwn(poiTexts, poi.id)) {
        issues.push({
          file,
          line: lineOf(located, ['pois']),
          message: `missing text for point of interest "${poi.id}"`,
        });
      }
    }
    for (const id of Object.keys(poiTexts)) {
      if (!place.pois.some((poi) => poi.id === id)) {
        issues.push({
          file,
          line: lineOf(located, ['pois', id]),
          message: `pois.${id}: no point of interest with this id in place.json`,
        });
      }
    }
  }
}

/** File ammessi nella cartella di un luogo: dati, un testo per lingua, immagini. */
function checkUnexpectedFiles(
  dir: string,
  files: ContentFiles,
  locales: readonly string[],
  issues: ContentIssue[],
): void {
  const expected = new Set(['place.json', ...locales.map((locale) => `${locale}.md`)]);
  for (const path of files.keys()) {
    if (!path.startsWith(`${dir}/`)) continue;
    const name = path.slice(dir.length + 1);
    if (expected.has(name) || /^images\/[^/]+$/.test(name)) continue;
    issues.push({
      file: path,
      line: 1,
      message: `unexpected file (allowed: place.json, ${[...expected].slice(1).join(', ')}, images/*)`,
    });
  }
}

/**
 * Tutti i problemi dei contenuti, in ordine di file. `locales` sono le lingue del sito
 * (`src/i18n/locales.ts`).
 */
export function checkContent(
  files: ContentFiles,
  locales: readonly string[],
  contentDir = 'content',
): ContentIssue[] {
  const issues: ContentIssue[] = [];

  const worldFile = `${contentDir}/world.json`;
  const worldText = files.get(worldFile);
  let zones: readonly Zone[] | undefined;
  if (worldText === undefined) {
    issues.push({ file: worldFile, line: 1, message: 'missing file' });
  } else {
    const world = parseJsonFile(worldFile, worldText, WorldSchema, issues);
    if (world !== undefined) {
      const violations = worldRuleViolations(world);
      for (const message of violations) issues.push({ file: worldFile, line: 1, message });
      if (violations.length === 0) zones = world.zones;
    }
  }

  const placesDir = `${contentDir}/places`;
  const depth = placesDir.split('/').length;
  const placeFiles = [...files.keys()].filter((path) => path.startsWith(`${placesDir}/`));
  // Un file direttamente in `places/` non appartiene a nessun luogo (salvo un README).
  for (const path of placeFiles) {
    if (path.split('/').length === depth + 1 && path !== `${placesDir}/README.md`) {
      issues.push({
        file: path,
        line: 1,
        message: 'unexpected file: each place needs its own folder',
      });
    }
  }
  const dirs = [
    ...new Set(
      placeFiles
        .filter((path) => path.split('/').length > depth + 1)
        .map((path) =>
          path
            .split('/')
            .slice(0, depth + 1)
            .join('/'),
        ),
    ),
  ].sort();

  const places: CheckedPlace[] = [];
  for (const dir of dirs) {
    const file = `${dir}/place.json`;
    const text = files.get(file);
    let place: Place | undefined;
    if (text === undefined) {
      issues.push({ file, line: 1, message: 'missing file' });
    } else {
      place = parseJsonFile(file, text, PlaceSchema, issues);
      if (place !== undefined) {
        const checked: CheckedPlace = { dir, file, place, located: locate(text) };
        checkPlaceReferences(checked, zones, issues);
        places.push(checked);
      }
    }
    checkTexts(dir, place, files, locales, issues);
    checkUnexpectedFiles(dir, files, locales, issues);
  }
  checkUniqueAcrossPlaces(places, issues);

  return issues.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}
