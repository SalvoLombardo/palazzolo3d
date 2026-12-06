import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CameraBookmarkSchema, parsePlace, PlaceSchema, PlaceholderSpecSchema } from './place.ts';
import { PlaceTextSchema } from './placeText.ts';

/** Fixture valide condivise con i test di `content:check`. */
const FIXTURE = new URL('../../../tests/fixtures/content-check/content/places/', import.meta.url);
const church = JSON.parse(
  readFileSync(new URL('chiesa-madre/place.json', FIXTURE), 'utf8'),
) as Record<string, unknown>;
const corso = JSON.parse(
  readFileSync(new URL('corso-principale/place.json', FIXTURE), 'utf8'),
) as Record<string, unknown>;

const issuesOf = (data: unknown) =>
  PlaceSchema.safeParse(data).error?.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  })) ?? [];

describe('PlaceSchema', () => {
  it('accepts a place with a monument and one without', () => {
    expect(issuesOf(church)).toEqual([]);
    expect(issuesOf(corso)).toEqual([]);
  });

  it('deduces the types used by the code: the monument heading is a number', () => {
    const place = parsePlace(church);
    expect(place.monument?.headingDeg).toBe(180);
    expect(place.monument?.placeholder.kind).toBe('church-baroque');
  });

  it('requires at least one bookmark: the arrival view', () => {
    expect(issuesOf({ ...corso, bookmarks: [] })).toEqual([
      { path: 'bookmarks', message: expect.any(String) as string },
    ]);
  });

  it.each([
    ['a heading of 360° (use 0)', { headingDeg: 360 }],
    ['a negative heading', { headingDeg: -10 }],
  ])('rejects %s', (_name, change) => {
    const monument = { ...(church.monument as object), ...change };
    expect(issuesOf({ ...church, monument }).map((issue) => issue.path)).toEqual([
      'monument.headingDeg',
    ]);
  });

  it('rejects a slug that is not kebab-case and an order below 1', () => {
    expect(issuesOf({ ...corso, slug: 'Corso_Principale', order: 0 }).map((i) => i.path)).toEqual([
      'slug',
      'order',
    ]);
  });

  it('rejects an OSM reference in the wrong form', () => {
    expect(issuesOf({ ...church, osm: 'https://osm.org/way/123' }).map((i) => i.path)).toEqual([
      'osm',
    ]);
  });

  it('rejects a point of interest without a known frame', () => {
    const pois = [{ id: 'x', kind: 'detail', position: { frame: 'scene', offset: [0, 0, 0] } }];
    expect(issuesOf({ ...church, pois }).map((issue) => issue.path)).toEqual([
      'pois.0.position.frame',
    ]);
  });
});

describe('CameraBookmarkSchema', () => {
  it('requires three finite coordinates', () => {
    const result = CameraBookmarkSchema.safeParse({
      id: 'a',
      position: [0, 1],
      target: [0, 0, Number.NaN],
    });
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'position',
      'target.2',
    ]);
  });
});

describe('PlaceholderSpecSchema', () => {
  const church = {
    kind: 'church-baroque',
    width: 18,
    depth: 40,
    facadeHeight: 24,
    orders: 2,
  };

  it('accepts a church without dome and bell tower', () => {
    expect(PlaceholderSpecSchema.safeParse(church).success).toBe(true);
  });

  it('reports a centre bell tower lower than the facade on its height', () => {
    const result = PlaceholderSpecSchema.safeParse({
      ...church,
      bellTower: { height: 24, position: 'centre' },
    });
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['bellTower.height']);
  });

  it.each([
    ['a fractional number of orders', { orders: 1.5 }],
    ['four orders', { orders: 4 }],
    ['a bell tower in an unknown position', { bellTower: { height: 30, position: 'back' } }],
    [
      'a centre bell tower lower than the facade',
      { bellTower: { height: 20, position: 'centre' } },
    ],
  ])('rejects %s', (_name, change) => {
    expect(PlaceholderSpecSchema.safeParse({ ...church, ...change }).success).toBe(false);
  });
});

describe('PlaceTextSchema', () => {
  const text = { title: 'Chiesa Madre', summary: 'La chiesa principale.' };

  it('accepts a text without points of interest and images', () => {
    expect(PlaceTextSchema.safeParse(text).success).toBe(true);
  });

  it('requires the alternative text of every image', () => {
    const result = PlaceTextSchema.safeParse({ ...text, images: [{ file: 'facciata.jpg' }] });
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['images.0.alt']);
  });

  it.each(['Facciata.JPG', 'facciata.gif', '../segreto.jpg', 'facciata chiesa.jpg'])(
    'rejects the image file name "%s"',
    (file) => {
      const result = PlaceTextSchema.safeParse({ ...text, images: [{ file, alt: 'Facciata.' }] });
      expect(result.success).toBe(false);
    },
  );

  it('rejects an empty title and an unknown field', () => {
    const result = PlaceTextSchema.safeParse({ ...text, title: '', subtitle: 'x' });
    expect(result.error?.issues.map((issue) => issue.code)).toEqual([
      'too_small',
      'unrecognized_keys',
    ]);
  });
});
