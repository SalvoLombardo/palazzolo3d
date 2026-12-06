import { describe, expect, it } from 'vitest';

import { parseExploreOptions } from './options.ts';

describe('parseExploreOptions', () => {
  const world = { scene: 'world' } as const;
  it.each([
    ['', { probe: false, deterministic: false, debug: false, ...world }],
    ['?debug', { probe: false, deterministic: false, debug: true, ...world }],
    ['?test', { probe: true, deterministic: true, debug: false, ...world }],
    ['?test=1', { probe: true, deterministic: true, debug: false, ...world }],
    ['?lang=it&test', { probe: true, deterministic: true, debug: false, ...world }],
    ['?test=live', { probe: true, deterministic: false, debug: false, ...world }],
    ['?test&debug', { probe: true, deterministic: true, debug: true, ...world }],
    ['?debug=0', { probe: false, deterministic: false, debug: true, ...world }],
    ['?test&scene=test', { probe: true, deterministic: true, debug: false, scene: 'test' }],
  ])('reads "%s"', (search, expected) => {
    expect(parseExploreOptions(search)).toEqual(expected);
  });

  it.each(['?scene=', '?scene=TEST', '?scene=../models', '?scene=world'])(
    'falls back to the real world for "%s"',
    (search) => {
      expect(parseExploreOptions(search).scene).toBe('world');
    },
  );
});
