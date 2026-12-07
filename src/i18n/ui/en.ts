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
    'Technical preview: for now the scene shows the terrain, the buildings and the streets around three places of Palazzolo; churches and monuments will come later.',
  'explore.canvasLabel':
    '3D scene of Palazzolo Acreide under a blue sky: three patches of the old town around Piazza del Popolo, Corso Vittorio Emanuele, which runs west, and Piazza San Paolo, about 300 metres further north. On earth-coloured ground, the buildings are light blocks with simple shapes, the streets grey ribbons and the footpaths lighter ribbons. Churches and monuments are not there yet.',
  'explore.loading': 'Loading the 3D scene…',
  'explore.loadingEngine': 'Step 1 of 2: downloading the 3D engine',
  'explore.loadingScene': 'Step 2 of 2: starting the scene and loading the models',
  'explore.ready': 'The 3D scene is ready.',
  'explore.unsupported':
    'This browser cannot display the 3D scene (WebGL2 is required). You can still read the site content.',
  'explore.error': 'The 3D scene could not be started. Try reloading the page.',
  'explore.noscript': 'The 3D scene requires JavaScript.',
  'explore.textVersionLink': 'Read the text version',
  'explore.textVersion': 'Text version',
  'explore.textVersionIntro': 'What the 3D scene shows, without the need for graphics.',
  'explore.textVersionPlaces':
    'The pages of the places, readable without 3D too, will arrive with the next updates of the site.',
  'explore.backHome': 'Back to the home page',
  'explore.views': 'Views',
  'explore.view.overview': 'Overview',
  'explore.view.north': 'Towards the north',
  'explore.hint':
    'Drag to rotate the view. To move around use two fingers or the right mouse button; to zoom pinch the screen or use the mouse wheel. With the scene selected you can also use the keyboard: press ? for the list of controls.',
  'explore.helpOpen': 'Controls',
  'explore.helpTitle': 'How to move around the scene',
  'explore.helpPointer': 'Mouse and touch',
  'explore.helpKeyboard': 'Keyboard',
  'explore.helpKeyboardIntro': 'First select the scene, with the Tab key or a click.',
  'explore.helpRotate': 'Rotate the view',
  'explore.helpMove': 'Move around',
  'explore.helpZoom': 'Zoom in and out',
  'explore.helpOpenThis': 'Open this window',
  'explore.helpCloseThis': 'Close this window',
  'explore.helpDrag': 'One finger or left mouse button',
  'explore.helpTwoFingers': 'Two fingers or right mouse button',
  'explore.helpPinch': 'Pinch or mouse wheel',
  'explore.helpArrows': 'Arrow keys',
  'explore.helpShiftArrows': 'Shift + arrow keys, or W A S D',
  'explore.helpPlusMinus': '+ and −',
  'explore.helpClose': 'Close',
  'explore.tour': 'Visit route',
  'explore.tourPlaces': 'Places',
  'explore.tourPrevious': 'Previous place',
  'explore.tourNext': 'Next place',
  'explore.tourHint':
    'Choose a place to see its points of interest. In the scene you can also tap the round markers.',
  'explore.pois': 'Points of interest',
  'explore.noPois': 'This place has no points of interest yet.',
  'explore.announcePlace': 'Place:',
  'explore.announcePoi': 'Point of interest:',
  'explore.helpTap': 'Click or tap on a round marker',
  'explore.helpSelectPoi': 'Choose a point of interest',
  'explore.helpBrackets': '[ and ]',
  'explore.helpPlaces': 'Previous and next place',
  'explore.creditsTerrain': 'Terrain:',
  'footer.license': 'Source code released under the EUPL-1.2 licence.',
  'footer.source': 'Source code',
} as const satisfies Record<keyof typeof it, string>;
