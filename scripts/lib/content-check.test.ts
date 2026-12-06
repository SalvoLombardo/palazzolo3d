import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { LOCALES } from '../../src/i18n/locales.ts';
import { checkContent, formatIssue, readContentFiles, type ContentIssue } from './content-check.ts';

/**
 * Fixture valida (`tests/fixtures/content-check/`): due zone, una chiesa con monumento,
 * punti di interesse e un'immagine, un corso senza monumento. Ogni test la modifica in un
 * solo punto e si aspetta un solo problema, con file e riga esatti.
 */
const FIXTURE_ROOT = join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'content-check');
const BASE = readContentFiles(FIXTURE_ROOT);

const CHURCH = 'content/places/chiesa-madre';
const PLACE = `${CHURCH}/place.json`;
const IT = `${CHURCH}/it.md`;
const EN = `${CHURCH}/en.md`;

function text(path: string): string {
  const content = BASE.get(path);
  if (content === undefined) throw new Error(`No fixture file ${path}`);
  return content;
}

/** Copia dei file con una sostituzione testuale in `path` (che deve trovare il testo). */
function replacing(path: string, search: string, replacement: string): Map<string, string> {
  const before = text(path);
  if (!before.includes(search)) throw new Error(`"${search}" not found in ${path}`);
  return new Map(BASE).set(path, before.replace(search, replacement));
}

/** Riga, da 1, della prima occorrenza di `needle` nel file della fixture modificato. */
function lineIn(files: ReadonlyMap<string, string>, path: string, needle: string): number {
  const content = files.get(path) ?? '';
  const index = content.indexOf(needle);
  if (index === -1) throw new Error(`"${needle}" not found in ${path}`);
  return content.slice(0, index).split('\n').length;
}

const check = (files: ReadonlyMap<string, string>): ContentIssue[] => checkContent(files, LOCALES);

describe('checkContent', () => {
  it('accepts the valid fixture', () => {
    expect(check(BASE)).toEqual([]);
  });

  it('accepts a content folder with only world.json (no places yet)', () => {
    const files = new Map([...BASE].filter(([path]) => path === 'content/world.json'));
    expect(check(files)).toEqual([]);
  });

  it('formats an issue as file:line: message, the format editors turn into links', () => {
    expect(formatIssue({ file: PLACE, line: 3, message: 'boom' })).toBe(
      'content/places/chiesa-madre/place.json:3: boom',
    );
  });

  describe('shape of place.json (Zod schema)', () => {
    it('points at the line of a wrong value', () => {
      const files = replacing(PLACE, '"headingDeg": 180', '"headingDeg": 360');
      expect(check(files)).toEqual([
        {
          file: PLACE,
          line: lineIn(files, PLACE, '"headingDeg"'),
          message: expect.stringMatching(/^monument\.headingDeg: /) as string,
        },
      ]);
    });

    it('points at the key of an unknown field', () => {
      const files = replacing(PLACE, '"orders": 2,', '"orders": 2,\n      "colour": "red",');
      expect(check(files)).toEqual([
        {
          file: PLACE,
          line: lineIn(files, PLACE, '"colour"'),
          message: 'monument.placeholder.colour: unknown field',
        },
      ]);
    });

    it('points at the parent object of a missing field', () => {
      const files = replacing(PLACE, '"headingDeg": 180,', '');
      const [issue] = check(files);
      expect(issue?.line).toBe(lineIn(files, PLACE, '"monument"'));
      expect(issue?.message).toMatch(/^monument\.headingDeg: /);
    });

    it('rejects an unknown placeholder kind', () => {
      const files = replacing(PLACE, '"church-baroque"', '"pagoda"');
      const [issue] = check(files);
      expect(issue?.message).toMatch(/^monument\.placeholder\.kind: /);
    });

    it('rejects an implausible size (probably centimetres instead of metres)', () => {
      const files = replacing(PLACE, '"width": 18', '"width": 1800');
      expect(check(files)[0]?.message).toMatch(/^monument\.placeholder\.width: /);
    });

    it('rejects duplicate ids, at the second one', () => {
      const files = replacing(PLACE, '"id": "facade"', '"id": "arrival"');
      expect(check(files)).toEqual([
        {
          file: PLACE,
          line: lineIn(files, PLACE, '{ "id": "arrival", "position": [10'),
          message: 'bookmarks[1].id: duplicate id "arrival"',
        },
      ]);
    });

    it('rejects a bookmark that looks at itself', () => {
      const files = replacing(PLACE, '"target": [10, 12, -20]', '"target": [10, 6, 10]');
      expect(check(files)[0]?.message).toBe('bookmarks[1].target: position and target must differ');
    });

    it('rejects a point of interest relative to a monument that does not exist', () => {
      const corso = 'content/places/corso-principale/place.json';
      const files = replacing(
        corso,
        '"pois": []',
        '"pois": [{ "id": "x", "kind": "detail", "position": { "frame": "monument", "offset": [0, 1, 0] } }]',
      );
      expect(check(files).map((issue) => issue.message)).toContain(
        'pois[0].position.frame: a position relative to the monument needs a "monument"',
      );
    });

    it('reports invalid JSON with its line', () => {
      const files = replacing(PLACE, '"order": 1,', '"order": 1,,');
      expect(check(files)).toEqual([
        {
          file: PLACE,
          line: lineIn(files, PLACE, '"order"'),
          message: expect.stringMatching(/^invalid JSON: /) as string,
        },
      ]);
    });
  });

  describe('references between files', () => {
    it('requires the slug to match the folder', () => {
      const files = replacing(PLACE, '"slug": "chiesa-madre"', '"slug": "chiesa-nuova"');
      expect(check(files)).toEqual([
        {
          file: PLACE,
          line: 2,
          message: 'slug "chiesa-nuova" must match the folder name "chiesa-madre"',
        },
      ]);
    });

    it('requires the zone to exist in world.json', () => {
      const files = replacing(PLACE, '"zone": "piazza"', '"zone": "altrove"');
      expect(check(files)).toEqual([
        { file: PLACE, line: 3, message: 'zone "altrove" does not exist in content/world.json' },
      ]);
    });

    it('requires the place and its monument to lie inside the zone', () => {
      const files = new Map(BASE).set(
        PLACE,
        text(PLACE)
          .replace('"easting": 500000', '"easting": 499800')
          .replace('"easting": 500010', '"easting": 499800'),
      );
      expect(check(files)).toEqual([
        {
          file: PLACE,
          line: lineIn(files, PLACE, '"location"'),
          message: 'location must lie inside zone "piazza"',
        },
        {
          file: PLACE,
          line: lineIn(files, PLACE, '"anchor"'),
          message: 'monument.anchor must lie inside zone "piazza"',
        },
      ]);
    });

    it('rejects two places with the same order', () => {
      const corso = 'content/places/corso-principale/place.json';
      const files = replacing(corso, '"order": 2', '"order": 1');
      expect(check(files)).toEqual([
        {
          file: corso,
          line: lineIn(files, corso, '"order"'),
          message: 'order 1 is already used by "chiesa-madre"',
        },
      ]);
    });

    it('rejects two places with the same 3D model', () => {
      const other = 'content/places/chiesa-bis';
      const files = new Map(BASE);
      for (const [path, content] of BASE) {
        if (!path.startsWith(`${CHURCH}/`)) continue;
        files.set(
          path.replace(CHURCH, other),
          content
            .replace('"slug": "chiesa-madre"', '"slug": "chiesa-bis"')
            .replace('"order": 1', '"order": 3'),
        );
      }
      // I luoghi si controllano in ordine di cartella: il doppione è il secondo.
      expect(check(files)).toEqual([
        {
          file: PLACE,
          line: 8,
          message: 'assetId "chiesa-madre" is already used by "chiesa-bis"',
        },
      ]);
    });

    it('reports a missing world.json and a missing place.json', () => {
      const files = new Map(BASE);
      files.delete('content/world.json');
      files.delete(PLACE);
      expect(check(files).map(formatIssue)).toEqual([
        'content/places/chiesa-madre/place.json:1: missing file',
        'content/world.json:1: missing file',
      ]);
    });

    it('reports world.json problems, rules between fields included', () => {
      const files = replacing('content/world.json', '"maxEasting": 500100', '"maxEasting": 501500');
      expect(check(files).map((issue) => issue.message)).toEqual([
        'zones[0] "piazza" must lie inside aoi',
      ]);
    });
  });

  describe('translations', () => {
    it('requires a text for every language of the site', () => {
      const files = new Map(BASE);
      files.delete(EN);
      expect(check(files)).toEqual([{ file: EN, line: 1, message: 'missing translation (en)' }]);
    });

    it('requires the name of every point of interest', () => {
      const files = replacing(EN, '  belvedere:\n', '  belvedère:\n');
      expect(check(files).map(formatIssue)).toEqual([
        // Il nome con l'accento non è uno slug valido: lo segnala lo schema.
        expect.stringMatching(/^content\/places\/chiesa-madre\/en\.md:8: pois\.belv/) as string,
      ]);
    });

    it('reports a missing and an unknown point of interest', () => {
      const files = replacing(EN, '  belvedere:\n', '  terrazza:\n');
      expect(check(files)).toEqual([
        { file: EN, line: 4, message: 'missing text for point of interest "belvedere"' },
        {
          file: EN,
          line: 8,
          message: 'pois.terrazza: no point of interest with this id in place.json',
        },
      ]);
    });

    it('requires the same images in every language', () => {
      const files = replacing(
        EN,
        'images:\n  - file: facciata.jpg',
        'images:\n  - file: abside.jpg',
      );
      expect(check(files)).toEqual([
        { file: EN, line: 11, message: 'images must be the same as in it.md (facciata.jpg)' },
        {
          file: EN,
          line: 12,
          message: 'image "abside.jpg" not found in content/places/chiesa-madre/images/',
        },
      ]);
    });

    it('requires a frontmatter block', () => {
      const files = new Map(BASE).set(EN, 'Just text.\n');
      expect(check(files)).toEqual([
        {
          file: EN,
          line: 1,
          message: 'must start with a frontmatter block between two "---" lines',
        },
      ]);
    });

    it('reports invalid YAML with its line', () => {
      const files = replacing(EN, 'title: Mother Church', 'title: [Mother Church');
      const [issue] = check(files);
      expect(issue?.file).toBe(EN);
      expect(issue?.message).toMatch(/^invalid YAML: /);
    });

    it('rejects text with spaces at the edges', () => {
      const files = replacing(EN, 'title: Mother Church', "title: 'Mother Church '");
      expect(check(files)).toEqual([
        { file: EN, line: 2, message: 'title: must not start or end with spaces' },
      ]);
    });
  });

  describe('images', () => {
    it('requires the alternative text', () => {
      const files = replacing(IT, '    alt: La facciata della chiesa vista dalla piazza.\n', '');
      const [issue] = check(files);
      expect(issue?.file).toBe(IT);
      expect(issue?.line).toBe(lineIn(files, IT, '- file: facciata.jpg'));
      expect(issue?.message).toMatch(/^images\[0\]\.alt: /);
    });

    it('requires the image file to exist', () => {
      const files = new Map(BASE);
      files.delete(`${CHURCH}/images/facciata.jpg`);
      expect(check(files).map(formatIssue)).toEqual([
        'content/places/chiesa-madre/en.md:12: image "facciata.jpg" not found in content/places/chiesa-madre/images/',
        'content/places/chiesa-madre/it.md:12: image "facciata.jpg" not found in content/places/chiesa-madre/images/',
      ]);
    });
  });

  describe('Markdown body', () => {
    it('rejects raw HTML, at its line in the file', () => {
      const files = new Map(BASE).set(EN, `${text(EN)}\nA <img src=x onerror=alert(1)> picture.\n`);
      expect(check(files)).toEqual([
        {
          file: EN,
          line: lineIn(files, EN, 'A <img'),
          message: 'raw HTML is not allowed (write "\\<" for a literal "<")',
        },
      ]);
    });

    it('rejects a javascript: link', () => {
      const files = new Map(BASE).set(EN, `${text(EN)}\n[click](javascript:alert(1))\n`);
      expect(check(files)).toEqual([
        {
          file: EN,
          line: lineIn(files, EN, '[click]'),
          message: 'link scheme "javascript:" is not allowed (use https:)',
        },
      ]);
    });
  });

  describe('unexpected files', () => {
    it('rejects files a place does not use (a typo in a language file name, for example)', () => {
      const files = new Map(BASE).set(`${CHURCH}/fr.md`, text(EN));
      expect(check(files)).toEqual([
        {
          file: `${CHURCH}/fr.md`,
          line: 1,
          message: 'unexpected file (allowed: place.json, it.md, en.md, images/*)',
        },
      ]);
    });

    it('rejects files directly in places/, outside any place folder', () => {
      const files = new Map(BASE).set('content/places/notes.txt', '');
      expect(check(files)).toEqual([
        {
          file: 'content/places/notes.txt',
          line: 1,
          message: 'unexpected file: each place needs its own folder',
        },
      ]);
    });
  });
});

describe('the real content', () => {
  it('passes the check (the same as `npm run content:check`)', () => {
    const root = join(import.meta.dirname, '..', '..');
    expect(checkContent(readContentFiles(root), LOCALES).map(formatIssue)).toEqual([]);
  });
});
