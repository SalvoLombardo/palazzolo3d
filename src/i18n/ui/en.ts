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
  'home.exploreLink': 'Try the 3D preview',
  'explore.title': 'Explore in 3D',
  'explore.description':
    'Technical preview of the interactive 3D scene of Palazzolo Acreide, right in your browser.',
  'explore.status':
    'Technical preview: for now the scene only contains test shapes, not the places of Palazzolo.',
  'explore.canvasLabel':
    'Test 3D scene: a light-coloured ground with a block, a column, a dome and a red cone pointing north, under a blue sky.',
  'explore.loading': 'Loading the 3D scene…',
  'explore.unsupported':
    'This browser cannot display the 3D scene (WebGL2 is required). You can still read the site content.',
  'explore.error': 'The 3D scene could not be started. Try reloading the page.',
  'explore.noscript': 'The 3D scene requires JavaScript.',
  'explore.backHome': 'Back to the home page',
  'explore.views': 'Views',
  'explore.view.overview': 'Overview',
  'explore.view.north': 'Towards the north',
  'explore.help':
    'Drag to rotate the view. To move around use two fingers or the right mouse button; to zoom pinch the screen or use the mouse wheel.',
  'footer.license': 'Source code released under the EUPL-1.2 licence.',
  'footer.source': 'Source code',
} as const satisfies Record<keyof typeof it, string>;
