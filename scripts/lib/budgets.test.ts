import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { checkBudgets, type Budgets } from './budgets.ts';
import { fakeGlb } from './glb.fixture.ts';

const budgets: Budgets = {
  pages: {
    default: { maxJsGzipKiB: 1, maxCssGzipKiB: 1 },
    overrides: [{ pathPrefix: '/it/esplora/', maxJsGzipKiB: 50, maxCssGzipKiB: 1 }],
  },
  maxLazyChunkGzipKiB: 40,
  forbiddenInitialJs: [{ marker: '__THREE__', name: 'Three.js' }],
  isolatedModules: [],
  maxTotalDistMiB: 1,
  forbidInlineScripts: true,
  forbidInlineStyles: true,
};

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
// Byte casuali: non si comprimono, quindi la dimensione gzip ≈ dimensione reale.
const incompressible = (kib: number): Uint8Array => new Uint8Array(randomBytes(kib * 1024));

const page = (head: string, body = ''): Uint8Array =>
  text(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`);

describe('checkBudgets', () => {
  it('passes a light page and reports its sizes', () => {
    const files = new Map([
      ['it/index.html', page('<link rel="stylesheet" href="/_astro/a.css">')],
      ['_astro/a.css', text('body{color:red}')],
    ]);
    const report = checkBudgets(files, budgets);
    expect(report.violations).toEqual([]);
    expect(report.pages).toHaveLength(1);
    expect(report.pages[0]?.page).toBe('/it/');
    expect(report.pages[0]?.cssGzipKiB).toBeGreaterThan(0);
  });

  it('flags pages whose initial JavaScript exceeds the budget', () => {
    const files = new Map([
      ['it/index.html', page('<script type="module" src="/_astro/big.js"></script>')],
      ['_astro/big.js', incompressible(5)],
    ]);
    expect(checkBudgets(files, budgets).violations).toEqual([
      expect.stringMatching(/^\/it\/: initial JS 5\.\d KiB > 1 KiB$/),
    ]);
  });

  it('counts modulepreload links as initial JavaScript', () => {
    const files = new Map([
      ['it/index.html', page('<link rel="modulepreload" href="/_astro/dep.js">')],
      ['_astro/dep.js', incompressible(3)],
    ]);
    expect(checkBudgets(files, budgets).violations[0]).toContain('initial JS');
  });

  it('applies per-path overrides', () => {
    const files = new Map([
      ['it/esplora/index.html', page('<script type="module" src="/_astro/viewer.js"></script>')],
      ['_astro/viewer.js', incompressible(5)],
    ]);
    expect(checkBudgets(files, budgets).violations).toEqual([]);
  });

  it('flags a forbidden library in the initial JavaScript of a page', () => {
    const files = new Map([
      ['it/index.html', page('<script type="module" src="/_astro/boot.js"></script>')],
      ['_astro/boot.js', text('window.__THREE__="187";')],
    ]);
    expect(checkBudgets(files, budgets).violations).toEqual([
      '/it/: initial JS /_astro/boot.js contains Three.js (load it lazily)',
    ]);
  });

  it('allows a forbidden library in lazily loaded chunks and lists every chunk', () => {
    const files = new Map([
      ['it/index.html', page('<script type="module" src="/_astro/boot.js"></script>')],
      ['_astro/boot.js', text('import("./viewer.js")')],
      ['_astro/viewer.js', text('window.__THREE__="187";')],
    ]);
    const report = checkBudgets(files, budgets);
    expect(report.violations).toEqual([]);
    expect(report.chunks.map((chunk) => chunk.file).sort()).toEqual([
      '_astro/boot.js',
      '_astro/viewer.js',
    ]);
  });

  describe('isolated modules (e.g. the debug panel)', () => {
    const withDebug: Budgets = {
      ...budgets,
      isolatedModules: [
        { marker: 'DEBUG_ONLY', name: 'the debug panel', onlyIn: '_astro/DebugPanel.' },
      ],
    };

    it('accepts the module in its own chunk only', () => {
      const files = new Map([
        ['_astro/viewer.abc.js', text('import("./DebugPanel.def.js")')],
        ['_astro/DebugPanel.def.js', text('const label = "DEBUG_ONLY";')],
      ]);
      expect(checkBudgets(files, withDebug).violations).toEqual([]);
    });

    it('flags the module bundled into another chunk', () => {
      const files = new Map([
        ['_astro/viewer.abc.js', text('const label = "DEBUG_ONLY";')],
        ['_astro/DebugPanel.def.js', text('const label = "DEBUG_ONLY";')],
      ]);
      expect(checkBudgets(files, withDebug).violations).toEqual([
        '_astro/viewer.abc.js contains the debug panel, allowed only in _astro/DebugPanel.*',
      ]);
    });

    it('fails when the marker is found nowhere, so the rule cannot go silently stale', () => {
      const files = new Map([['_astro/viewer.abc.js', text('nothing here')]]);
      expect(checkBudgets(files, withDebug).violations).toEqual([
        'the debug panel not found in any JS file: update its marker in budgets.json',
      ]);
    });
  });

  it('flags lazy chunks over the per-chunk budget', () => {
    const files = new Map([['_astro/engine.js', incompressible(45)]]);
    expect(checkBudgets(files, budgets).violations).toEqual([
      expect.stringContaining('_astro/engine.js'),
    ]);
  });

  it('flags a dist folder over the total budget', () => {
    const files = new Map([['models/huge.glb', new Uint8Array(2 * 1024 * 1024)]]);
    expect(checkBudgets(files, budgets).violations).toEqual([
      expect.stringContaining('dist/ total 2.00 MiB > 1 MiB'),
    ]);
  });

  it.each([
    ['<script>alert(1)</script>', 'inline <script>'],
    ['<style>body{}</style>', 'inline style'],
    ['', 'inline style', '<p style="color:red">x</p>'],
  ])('flags inline code blocked by the CSP: %s', (head, expected, body = '') => {
    const files = new Map([['it/index.html', page(head, body)]]);
    expect(checkBudgets(files, budgets).violations.join()).toContain(expected);
  });

  it('allows non-executable JSON scripts', () => {
    const files = new Map([
      ['it/index.html', page('<script type="application/ld+json">{"@type":"Place"}</script>')],
    ]);
    expect(checkBudgets(files, budgets).violations).toEqual([]);
  });

  it('ignores redirect pages and reports missing referenced files', () => {
    const files = new Map([
      ['index.html', text('<meta http-equiv="refresh" content="0;url=/it/"><script>x</script>')],
      ['en/index.html', page('<script type="module" src="/_astro/missing.js"></script>')],
    ]);
    expect(checkBudgets(files, budgets).violations).toEqual([
      'Referenced file not found in dist: /_astro/missing.js',
    ]);
  });

  describe('world data', () => {
    const world = {
      manifest: 'world/manifest.json',
      maxZoneMiB: 0.01,
      maxTotalMiB: 0.015,
      maxZoneDrawCalls: 2,
      maxZoneTriangles: 1000,
    };
    /** Un GLB di `kib` KiB con una primitiva per voce di `triangles`. */
    const glb = (kib: number, ...triangles: number[]): Uint8Array =>
      fakeGlb({ bytes: kib * 1024, primitives: triangles.map((count) => ({ triangles: count })) });
    const sha256 = '0'.repeat(64);
    const layer = (folder: string, id: string) => ({
      file: `${folder}/${id}.glb`,
      sha256,
      bytes: 1,
      triangles: 2,
    });
    // Le zone il cui id inizia per "built" hanno anche il layer degli edifici.
    const zone = (id: string) => ({
      id,
      bounds: { min: [0, 0, 0], max: [1, 1, 1] },
      layers: {
        terrain: layer('terrain', id),
        ...(id.startsWith('built') ? { buildings: layer('buildings', id) } : {}),
      },
    });
    const manifest = (...ids: string[]): Uint8Array =>
      text(
        JSON.stringify({
          formatVersion: 1,
          pipelineVersion: '0.1.0',
          crs: 'EPSG:32633',
          origin: { easting: 0, northing: 0, elevation: 0 },
          zones: ids.map(zone),
          sources: [{ id: 'dem', license: 'CC BY 4.0', attribution: 'x', sha256 }],
        }),
      );

    it('measures the real files of each zone', () => {
      const files = new Map([
        ['world/manifest.json', manifest('a', 'b')],
        ['world/terrain/a.glb', glb(4, 300)],
        ['world/terrain/b.glb', glb(2, 100)],
      ]);
      const report = checkBudgets(files, { ...budgets, world });
      expect(report.violations).toEqual([]);
      expect(report.zones).toEqual([
        { zone: 'a', mib: 4 / 1024, drawCalls: 1, triangles: 300 },
        { zone: 'b', mib: 2 / 1024, drawCalls: 1, triangles: 100 },
      ]);
    });

    it('adds the buildings to the weight, draw calls and triangles of their zone', () => {
      const files = new Map([
        ['world/manifest.json', manifest('a', 'built')],
        ['world/terrain/a.glb', glb(1, 300)],
        ['world/terrain/built.glb', glb(1, 300)],
        ['world/buildings/built.glb', glb(3, 600)],
      ]);
      expect(checkBudgets(files, { ...budgets, world }).zones).toEqual([
        { zone: 'a', mib: 1 / 1024, drawCalls: 1, triangles: 300 },
        { zone: 'built', mib: 4 / 1024, drawCalls: 2, triangles: 900 },
      ]);
    });

    it('flags zones with too many draw calls or triangles, and unreadable GLB files', () => {
      const files = new Map([
        ['world/manifest.json', manifest('a', 'built')],
        ['world/terrain/a.glb', glb(1, 300, 300, 300)],
        ['world/terrain/built.glb', new Uint8Array(1024)],
        ['world/buildings/built.glb', glb(1, 1200)],
      ]);
      expect(checkBudgets(files, { ...budgets, world }).violations).toEqual([
        'world/terrain/built.glb is not a readable GLB',
        'zone a: 3 draw calls > 2',
        'zone built: 1200 triangles > 1000',
      ]);
    });

    it('flags heavy zones, a heavy world and missing files', () => {
      const files = new Map([
        ['world/manifest.json', manifest('a', 'b', 'c')],
        ['world/terrain/a.glb', glb(20, 10)],
        ['world/terrain/b.glb', glb(1, 10)],
      ]);
      expect(checkBudgets(files, { ...budgets, world }).violations).toEqual([
        'World file not found in dist: world/terrain/c.glb',
        'zone a: 0.02 MiB > 0.01 MiB',
        'world total 0.02 MiB > 0.015 MiB',
      ]);
    });

    it('fails when the manifest is missing or invalid', () => {
      expect(checkBudgets(new Map(), { ...budgets, world }).violations).toEqual([
        'World manifest not found in dist: world/manifest.json',
      ]);
      const broken = new Map([['world/manifest.json', text('{"zones": []}')]]);
      expect(checkBudgets(broken, { ...budgets, world }).violations).toEqual([
        'world/manifest.json does not match WorldManifestSchema',
      ]);
    });
  });

  describe('3D models (M4.4)', () => {
    const models = {
      folder: 'models/',
      maxModelMiB: 0.01,
      maxModelDrawCalls: 2,
      maxModelTriangles: 1000,
      maxMaterials: 8,
      maxColorTextureSize: 2048,
      maxDataTextureSize: 1024,
    };
    const glb = (kib: number, ...triangles: number[]): Uint8Array =>
      fakeGlb({ bytes: kib * 1024, primitives: triangles.map((count) => ({ triangles: count })) });

    it('measures every GLB in the models folder, in alphabetical order', () => {
      const files = new Map([
        ['models/torre.glb', glb(2, 100)],
        ['models/chiesa.glb', glb(4, 300, 200)],
        ['models/README.txt', text('non un modello')],
        ['world/terrain/a.glb', glb(1, 5000)],
      ]);
      const report = checkBudgets(files, { ...budgets, models });
      expect(report.models).toEqual([
        { file: 'models/chiesa.glb', mib: 4 / 1024, drawCalls: 2, triangles: 500 },
        { file: 'models/torre.glb', mib: 2 / 1024, drawCalls: 1, triangles: 100 },
      ]);
      expect(report.violations).toEqual([]);
    });

    it('flags heavy models, too many draw calls or triangles, and unreadable files', () => {
      const files = new Map([
        ['models/pesante.glb', glb(20, 10)],
        ['models/dettagliato.glb', glb(1, 900, 900, 10)],
        ['models/rotto.glb', new Uint8Array(64)],
      ]);
      expect(checkBudgets(files, { ...budgets, models }).violations).toEqual([
        'models/pesante.glb: 0.02 MiB > 0.01 MiB',
        'models/dettagliato.glb: 3 draw calls > 2',
        'models/dettagliato.glb: 1810 triangles > 1000',
        'models/rotto.glb is not a readable GLB',
      ]);
    });
  });
});
