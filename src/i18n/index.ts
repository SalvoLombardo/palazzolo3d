import type { Locale } from './locales';
import { en } from './ui/en';
import { it } from './ui/it';

export { DEFAULT_LOCALE, LOCALES, assertLocale, isLocale } from './locales';
export type { Locale } from './locales';
export { ROUTES, localePath, routeAlternates } from './routes';
export type { RouteId } from './routes';

/** Le chiavi valide dell'interfaccia: un refuso in una chiave è un errore di compilazione. */
export type UiKey = keyof typeof it;

const dictionaries: Record<Locale, Record<UiKey, string>> = { it, en };

/**
 * Restituisce la funzione di traduzione per una lingua.
 * Uso tipico in una pagina: `const t = useTranslations(locale); t('home.title')`.
 */
export function useTranslations(locale: Locale): (key: UiKey) => string {
  const dictionary = dictionaries[locale];
  return (key) => dictionary[key];
}
