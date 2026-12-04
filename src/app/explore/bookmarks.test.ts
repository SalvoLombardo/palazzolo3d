import { describe, expect, it } from 'vitest';

import { TEST_SCENE_BOOKMARKS } from '../../engine';
import { bookmarkFor } from './bookmarks.ts';

describe('bookmarkFor', () => {
  it('returns the view of a known bookmark', () => {
    expect(bookmarkFor('north')).toBe(TEST_SCENE_BOOKMARKS.north);
  });

  it.each([undefined, '', 'unknown', 'toString', '__proto__'])('ignores "%s"', (id) => {
    expect(bookmarkFor(id)).toBeUndefined();
  });
});
