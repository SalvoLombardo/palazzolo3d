import { describe, expect, it } from 'vitest';

import { parseExploreOptions } from './options.ts';

describe('parseExploreOptions', () => {
  it.each([
    ['', false],
    ['?debug', false],
    ['?test', true],
    ['?test=1', true],
    ['?lang=it&test', true],
  ])('reads test mode from "%s"', (search, testMode) => {
    expect(parseExploreOptions(search)).toEqual({ testMode });
  });
});
