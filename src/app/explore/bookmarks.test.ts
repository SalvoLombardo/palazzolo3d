import { describe, expect, it } from 'vitest';

import { bookmarkFor } from './bookmarks.ts';
import { WORLD_BOOKMARKS } from './scenes.ts';

describe('bookmarkFor', () => {
  it('returns the view of a known bookmark', () => {
    expect(bookmarkFor(WORLD_BOOKMARKS, 'north')).toBe(WORLD_BOOKMARKS.north);
  });

  it.each([undefined, '', 'unknown', 'toString', '__proto__'])('ignores "%s"', (id) => {
    expect(bookmarkFor(WORLD_BOOKMARKS, id)).toBeUndefined();
  });
});
