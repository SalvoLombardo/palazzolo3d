import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { headersFor, parseHeadersFile } from './headers-file.ts';

describe('parseHeadersFile', () => {
  it('parses patterns, headers and comments', () => {
    const rules = parseHeadersFile(
      [
        '# global headers',
        '/*',
        '  X-Content-Type-Options: nosniff',
        '  Referrer-Policy: strict-origin-when-cross-origin',
        '',
        '/_astro/*',
        '  Cache-Control: public, max-age=31536000, immutable',
      ].join('\n'),
    );
    expect(rules).toEqual([
      {
        pattern: '/*',
        headers: [
          ['X-Content-Type-Options', 'nosniff'],
          ['Referrer-Policy', 'strict-origin-when-cross-origin'],
        ],
      },
      {
        pattern: '/_astro/*',
        headers: [['Cache-Control', 'public, max-age=31536000, immutable']],
      },
    ]);
  });

  it('keeps colons inside header values', () => {
    const [rule] = parseHeadersFile("/*\n  Content-Security-Policy: img-src 'self' data:");
    expect(rule?.headers).toEqual([['Content-Security-Policy', "img-src 'self' data:"]]);
  });

  it('rejects a header before any pattern', () => {
    expect(() => parseHeadersFile('  X-Test: 1')).toThrow('line 1: header without a URL pattern');
  });

  it('rejects malformed header lines', () => {
    expect(() => parseHeadersFile('/*\n  not-a-header')).toThrow('line 2: expected');
  });
});

describe('headersFor', () => {
  const rules = parseHeadersFile(
    [
      '/*',
      '  X-Frame: global',
      '/_astro/*',
      '  Cache-Control: immutable',
      '  X-Frame: assets',
    ].join('\n'),
  );

  it('applies wildcard rules to every path', () => {
    expect(headersFor(rules, '/it/').get('x-frame')).toBe('global');
  });

  it('applies only the matching rules', () => {
    expect(headersFor(rules, '/it/').has('cache-control')).toBe(false);
    expect(headersFor(rules, '/_astro/index.css').get('cache-control')).toBe('immutable');
  });

  it('joins repeated headers like Cloudflare does', () => {
    expect(headersFor(rules, '/_astro/a.js').get('x-frame')).toBe('global, assets');
  });

  it('treats regex metacharacters in patterns literally', () => {
    const literal = parseHeadersFile('/a.b\n  X: 1');
    expect(headersFor(literal, '/a.b').get('x')).toBe('1');
    expect(headersFor(literal, '/axb').has('x')).toBe(false);
  });
});

describe('public/_headers', () => {
  // Il file reale del progetto deve essere sempre leggibile e contenere gli header
  // di sicurezza obbligatori (docs/security.md#header-http).
  const rules = parseHeadersFile(readFileSync('public/_headers', 'utf8'));
  const page = headersFor(rules, '/it/');

  it.each([
    'content-security-policy',
    'strict-transport-security',
    'x-content-type-options',
    'referrer-policy',
    'permissions-policy',
    'cross-origin-opener-policy',
  ])('sets %s on every page', (name) => {
    expect(page.get(name)).toBeTruthy();
  });

  it('has a CSP without unsafe-inline or unsafe-eval', () => {
    const csp = page.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toMatch(/'unsafe-eval'/);
  });
});
