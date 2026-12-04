import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, LOCALES, assertLocale, isLocale, localeHomePath } from './locales';

describe('locales', () => {
  it('includes the default locale among the supported ones', () => {
    expect(LOCALES).toContain(DEFAULT_LOCALE);
  });

  it('recognises supported locales', () => {
    for (const locale of LOCALES) {
      expect(isLocale(locale)).toBe(true);
    }
  });

  it.each([['fr'], ['IT'], [''], [' it'], [undefined], [null], [42], [{}]])(
    'rejects unsupported value %j',
    (value) => {
      expect(isLocale(value)).toBe(false);
    },
  );

  it('assertLocale returns the value when supported', () => {
    expect(assertLocale('en')).toBe('en');
  });

  it('assertLocale throws instead of silently falling back', () => {
    expect(() => assertLocale('de')).toThrow('Unsupported locale: de');
  });

  it('builds the home path with a trailing slash', () => {
    expect(localeHomePath('it')).toBe('/it/');
    expect(localeHomePath('en')).toBe('/en/');
  });
});
