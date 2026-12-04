import type { it } from './it';

/**
 * Stringhe dell'interfaccia in inglese.
 *
 * `satisfies Record<keyof typeof it, string>` fa controllare al compilatore che ci siano
 * TUTTE le chiavi del dizionario italiano e nessuna in più: una traduzione mancante è un
 * errore di compilazione, non un testo italiano che compare per sbaglio in produzione.
 */
export const en = {
  'site.name': 'Palazzolo Acreide 3D',
  'site.description':
    'Interactive 3D exploration of the Baroque landmarks of Palazzolo Acreide, a UNESCO World Heritage site in the Val di Noto.',
  'a11y.skipToContent': 'Skip to content',
  'nav.language': 'Language',
  'nav.languageName': 'English',
  'home.title': 'Palazzolo Acreide in 3D',
  'home.lead':
    'A new way to discover the Baroque squares and churches of Palazzolo Acreide, right in your browser.',
  'home.status': 'The site is under construction: this is a temporary page.',
  'footer.license': 'Source code released under the EUPL-1.2 licence.',
  'footer.source': 'Source code',
} as const satisfies Record<keyof typeof it, string>;
