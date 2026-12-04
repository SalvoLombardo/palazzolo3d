import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { contentTypeFor, resolveRequest } from './static-files.ts';

describe('resolveRequest', () => {
  let root: string;

  beforeAll(() => {
    // Struttura minima che imita dist/: una pagina per lingua e un asset.
    root = mkdtempSync(join(tmpdir(), 'palazzolo3d-dist-'));
    mkdirSync(join(root, 'it'));
    writeFileSync(join(root, 'it', 'index.html'), '<h1>it</h1>');
    mkdirSync(join(root, '_astro'));
    writeFileSync(join(root, '_astro', 'app.js'), '');
    mkdirSync(join(root, 'empty'));
  });

  it('serves index.html for a directory URL with a trailing slash', () => {
    expect(resolveRequest(root, '/it/')).toEqual({
      kind: 'file',
      filePath: join(root, 'it', 'index.html'),
    });
  });

  it('redirects a directory URL without the trailing slash', () => {
    expect(resolveRequest(root, '/it')).toEqual({ kind: 'redirect', location: '/it/' });
  });

  it('serves plain files', () => {
    expect(resolveRequest(root, '/_astro/app.js')).toEqual({
      kind: 'file',
      filePath: join(root, '_astro', 'app.js'),
    });
  });

  it.each(['/missing.html', '/empty/', '/%E0%A4%A'])('returns not-found for %s', (path) => {
    expect(resolveRequest(root, path)).toEqual({ kind: 'not-found' });
  });

  it.each(['/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/it/%00'])(
    'never escapes the root directory: %s',
    (path) => {
      expect(resolveRequest(root, path).kind).toBe('not-found');
    },
  );
});

describe('contentTypeFor', () => {
  it.each([
    ['index.html', 'text/html; charset=utf-8'],
    ['model.GLB', 'model/gltf-binary'],
    ['decoder.wasm', 'application/wasm'],
    ['unknown.bin', 'application/octet-stream'],
  ])('%s → %s', (file, type) => {
    expect(contentTypeFor(file)).toBe(type);
  });
});
