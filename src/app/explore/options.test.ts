import { describe, expect, it } from 'vitest';

import { parseExploreOptions } from './options.ts';

describe('parseExploreOptions', () => {
  it.each([
    ['', { probe: false, deterministic: false, debug: false }],
    ['?debug', { probe: false, deterministic: false, debug: true }],
    ['?test', { probe: true, deterministic: true, debug: false }],
    ['?test=1', { probe: true, deterministic: true, debug: false }],
    ['?lang=it&test', { probe: true, deterministic: true, debug: false }],
    ['?test=live', { probe: true, deterministic: false, debug: false }],
    ['?test&debug', { probe: true, deterministic: true, debug: true }],
    ['?debug=0', { probe: false, deterministic: false, debug: true }],
  ])('reads "%s"', (search, expected) => {
    expect(parseExploreOptions(search)).toEqual(expected);
  });
});
