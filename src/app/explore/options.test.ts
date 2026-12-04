import { describe, expect, it } from 'vitest';

import { parseExploreOptions } from './options.ts';

describe('parseExploreOptions', () => {
  it.each([
    ['', { probe: false, deterministic: false }],
    ['?debug', { probe: false, deterministic: false }],
    ['?test', { probe: true, deterministic: true }],
    ['?test=1', { probe: true, deterministic: true }],
    ['?lang=it&test', { probe: true, deterministic: true }],
    ['?test=live', { probe: true, deterministic: false }],
  ])('reads "%s"', (search, expected) => {
    expect(parseExploreOptions(search)).toEqual(expected);
  });
});
