import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { checkBudgets, type Budgets } from './budgets.ts';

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
});
