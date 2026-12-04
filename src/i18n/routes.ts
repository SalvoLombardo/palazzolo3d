import { LOCALES, type Locale } from './locales';

/**
 * Percorsi delle pagine in ogni lingua (docs/architecture.md, "Internazionalizzazione"):
 * unica fonte di verità per pagine, link e `hreflang`. Gli slug sono tradotti
 * (`/it/esplora/`, `/en/explore/`) perché un URL leggibile nella propria lingua è parte
 * dell'interfaccia; la stringa vuota indica la home della lingua.
 *
 * `satisfies` fa controllare al compilatore che ogni pagina abbia uno slug per OGNI lingua:
 * aggiungere una lingua senza tradurre i percorsi è un errore di compilazione.
 */
export const ROUTES = {
  home: { it: '', en: '' },
  explore: { it: 'esplora', en: 'explore' },
} as const satisfies Record<string, Record<Locale, string>>;

export type RouteId = keyof typeof ROUTES;

/** Percorso di una pagina in una lingua, sempre con la barra finale: `/it/esplora/`. */
export function localePath(locale: Locale, route: RouteId): string {
  const slug: string = ROUTES[route][locale];
  return slug === '' ? `/${locale}/` : `/${locale}/${slug}/`;
}

/** Percorso della stessa pagina in tutte le lingue: per il selettore di lingua e `hreflang`. */
export function routeAlternates(route: RouteId): Record<Locale, string> {
  return Object.fromEntries(LOCALES.map((locale) => [locale, localePath(locale, route)])) as Record<
    Locale,
    string
  >;
}
