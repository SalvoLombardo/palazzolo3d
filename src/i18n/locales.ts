/**
 * Lingue supportate dal sito: unica fonte di verità, usata sia dalla configurazione
 * di Astro (routing) sia dal codice delle pagine.
 *
 * Aggiungere una lingua = aggiungere il codice qui, il dizionario in `ui/` e i file
 * di contenuto. Nessuna modifica al motore 3D (architecture.md, "Internazionalizzazione").
 */
export const LOCALES = ['it', 'en'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'it';

/**
 * Restringe un valore qualunque (es. un parametro di rotta, che è una stringa
 * arbitraria) al tipo `Locale`. È un type guard: dopo `if (isLocale(x))` il
 * compilatore sa che `x` è `'it' | 'en'`.
 */
export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Converte un valore in `Locale` o fallisce in modo esplicito (mai un fallback silenzioso). */
export function assertLocale(value: unknown): Locale {
  if (!isLocale(value)) {
    throw new Error(`Unsupported locale: ${String(value)}`);
  }
  return value;
}

/** Percorso della home di una lingua, es. `/en/`. */
export function localeHomePath(locale: Locale): string {
  return `/${locale}/`;
}
