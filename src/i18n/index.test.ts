import { describe, expect, it } from 'vitest';

import { LOCALES, useTranslations } from './index';
import { en } from './ui/en';
import { it as itDictionary } from './ui/it';

describe('UI dictionaries', () => {
  // Il compilatore garantisce già che le chiavi coincidano (vedi ui/en.ts);
  // questi test proteggono da ciò che i tipi non vedono: valori vuoti o non tradotti.
  it('have the same keys in every locale', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(itDictionary).sort());
  });

  it.each(LOCALES)('has no empty strings in %s', (locale) => {
    const t = useTranslations(locale);
    for (const key of Object.keys(itDictionary) as (keyof typeof itDictionary)[]) {
      expect(t(key).trim(), `${locale}:${key}`).not.toBe('');
    }
  });

  it('returns the string of the requested locale', () => {
    expect(useTranslations('it')('a11y.skipToContent')).toBe('Salta al contenuto');
    expect(useTranslations('en')('a11y.skipToContent')).toBe('Skip to content');
  });
});
