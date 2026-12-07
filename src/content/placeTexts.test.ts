import { describe, expect, it } from 'vitest';

import { PLACES } from '../app/explore/places.ts';
import { parsePlaceText, placeText } from './placeTexts.ts';

describe('parsePlaceText', () => {
  it('reads and validates the frontmatter, ignoring the body', () => {
    const text = parsePlaceText('---\ntitle: Piazza\nsummary: Una piazza.\n---\n\nCorpo *libero*.');
    expect(text).toEqual({ title: 'Piazza', summary: 'Una piazza.' });
  });

  it('refuses a text without frontmatter or with invalid fields', () => {
    expect(() => parsePlaceText('title: Piazza')).toThrow(/frontmatter/);
    expect(() => parsePlaceText('---\ntitle: Piazza\n---\n')).toThrow();
  });
});

describe('placeText', () => {
  it('has a text in each language for every place, naming each of its POIs', () => {
    for (const place of PLACES) {
      for (const locale of ['it', 'en']) {
        const text = placeText(place.slug, locale);
        expect(text.title.length).toBeGreaterThan(0);
        expect(Object.keys(text.pois ?? {}).sort()).toEqual(place.pois.map((poi) => poi.id).sort());
      }
    }
  });

  it('refuses a missing text', () => {
    expect(() => placeText('nowhere', 'it')).toThrow(/nowhere\/it\.md/);
  });
});
