import { describe, expect, it } from 'vitest';

import {
  extractAnchors,
  extractInternalLinks,
  findBrokenLinks,
  githubSlug,
} from './markdown-links.ts';

describe('githubSlug', () => {
  it.each([
    ['Visione', 'visione'],
    ['7. Accessibilità per la PA italiana', '7-accessibilità-per-la-pa-italiana'],
    ['Mesh, geometria, materiale', 'mesh-geometria-materiale'],
    ['5.1 Moduli e responsabilità', '51-moduli-e-responsabilità'],
    ['glTF e GLB', 'gltf-e-glb'],
  ])('%s → %s', (heading, slug) => {
    expect(githubSlug(heading)).toBe(slug);
  });
});

describe('extractAnchors', () => {
  it('collects headings, duplicate suffixes and explicit anchors, ignoring code blocks', () => {
    const anchors = extractAnchors(
      [
        '# Titolo',
        '## Dettagli',
        '## Dettagli',
        '<a id="custom"></a>',
        '```',
        '# Not a heading',
        '```',
      ].join('\n'),
    );
    expect([...anchors].sort()).toEqual(['custom', 'dettagli', 'dettagli-1', 'titolo']);
  });
});

describe('extractInternalLinks', () => {
  it('keeps relative links and skips external ones', () => {
    const links = extractInternalLinks(
      '[a](docs/a.md) [b](https://example.com) [c](#sezione) [d](mailto:x@y.z) [e](img.png "title")',
    );
    expect(links).toEqual(['docs/a.md', '#sezione', 'img.png']);
  });
});

describe('findBrokenLinks', () => {
  const markdownFiles = new Map([
    ['README.md', '# Progetto\n[ok](docs/a.md#uno) [self](#progetto) [img](docs/img.png)'],
    ['docs/a.md', '# Uno\n[back](../README.md) [bad](missing.md) [anchor](#due)'],
  ]);
  const exists = (path: string): boolean => path === 'docs/img.png';

  it('reports missing files and anchors with the source file', () => {
    expect(findBrokenLinks({ markdownFiles, exists })).toEqual([
      'docs/a.md: missing file "missing.md"',
      'docs/a.md: missing anchor "#due"',
    ]);
  });
});
