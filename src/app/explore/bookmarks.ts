import type { CameraView } from '../../engine';
import type { BookmarkId, Bookmarks } from './scenes.ts';

/**
 * Restringe il valore di un attributo HTML (stringa qualunque) a un bookmark della scena.
 * `Object.hasOwn`: chiavi ereditate come `toString` o `__proto__` non sono bookmark.
 */
export function bookmarkFor(bookmarks: Bookmarks, id: string | undefined): CameraView | undefined {
  if (id === undefined || !Object.hasOwn(bookmarks, id)) return undefined;
  return bookmarks[id as BookmarkId];
}
