import { TEST_SCENE_BOOKMARKS, type CameraView } from '../../engine';

/**
 * Inquadrature raggiungibili dai pulsanti della pagina (`data-bookmark="…"`). Per ora
 * sono quelle della scena di prova; con i luoghi veri arriveranno dai contenuti.
 */
export type BookmarkId = keyof typeof TEST_SCENE_BOOKMARKS;

/** Restringe il valore di un attributo HTML (stringa qualunque) a un bookmark noto. */
export function bookmarkFor(id: string | undefined): CameraView | undefined {
  if (id === undefined || !Object.hasOwn(TEST_SCENE_BOOKMARKS, id)) return undefined;
  return TEST_SCENE_BOOKMARKS[id as BookmarkId];
}
