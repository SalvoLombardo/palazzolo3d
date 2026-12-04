import { describe, expect, it } from 'vitest';

import { LOCALES } from './locales';
import { localePath, routeAlternates, ROUTES, type RouteId } from './routes';

describe('localePath', () => {
  it('builds the home path of each locale', () => {
    expect(localePath('it', 'home')).toBe('/it/');
    expect(localePath('en', 'home')).toBe('/en/');
  });

  it('uses the translated slug', () => {
    expect(localePath('it', 'explore')).toBe('/it/esplora/');
    expect(localePath('en', 'explore')).toBe('/en/explore/');
  });

  it('never produces two pages with the same path', () => {
    const paths = (Object.keys(ROUTES) as RouteId[]).flatMap((route) =>
      LOCALES.map((locale) => localePath(locale, route)),
    );
    expect(new Set(paths).size).toBe(paths.length);
  });

  it.each(Object.entries(ROUTES))('uses URL-safe slugs for %s', (_route, slugs) => {
    for (const slug of Object.values(slugs)) expect(slug).toMatch(/^([a-z0-9]+(-[a-z0-9]+)*)?$/);
  });
});

describe('routeAlternates', () => {
  it('lists the same page in every locale', () => {
    expect(routeAlternates('explore')).toEqual({ it: '/it/esplora/', en: '/en/explore/' });
  });
});
