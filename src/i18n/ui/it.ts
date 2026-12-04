/**
 * Stringhe dell'interfaccia in italiano: è il dizionario di riferimento.
 * Le altre lingue devono avere esattamente le stesse chiavi (lo verifica il compilatore,
 * vedi `en.ts`). I testi dei luoghi NON stanno qui: sono contenuti (cartella `content/`).
 */
export const it = {
  'site.name': 'Palazzolo Acreide 3D',
  'site.description':
    'Esplorazione interattiva in 3D dei luoghi del barocco di Palazzolo Acreide, sito UNESCO del Val di Noto.',
  'a11y.skipToContent': 'Salta al contenuto',
  'nav.language': 'Lingua',
  'nav.languageName': 'Italiano',
  'home.title': 'Palazzolo Acreide in 3D',
  'home.lead':
    'Un modo nuovo per scoprire le piazze e le chiese barocche di Palazzolo Acreide, direttamente nel browser.',
  'home.status': 'Il sito è in costruzione: questa è una pagina provvisoria.',
  'home.exploreLink': 'Prova l’anteprima 3D',
  'explore.title': 'Esplora in 3D',
  'explore.description':
    'Anteprima tecnica della scena 3D interattiva di Palazzolo Acreide, direttamente nel browser.',
  'explore.status':
    'Anteprima tecnica: per ora la scena contiene solo forme geometriche di prova, non i luoghi di Palazzolo.',
  'explore.canvasLabel':
    'Scena 3D di prova: un piano chiaro con un blocco, una colonna, una cupola e un cono rosso che indica il nord, sotto un cielo azzurro.',
  'explore.loading': 'Caricamento della scena 3D…',
  'explore.unsupported':
    'Questo browser non può mostrare la scena 3D (serve WebGL2). Puoi comunque leggere i contenuti del sito.',
  'explore.error': 'Non è stato possibile avviare la scena 3D. Prova a ricaricare la pagina.',
  'explore.noscript': 'La scena 3D richiede JavaScript.',
  'explore.backHome': 'Torna alla home',
  'explore.views': 'Inquadrature',
  'explore.view.overview': 'Vista d’insieme',
  'explore.view.north': 'Verso il nord',
  'explore.help':
    'Trascina per ruotare la vista. Per spostarti usa due dita o il tasto destro del mouse; per avvicinarti pizzica lo schermo o usa la rotella.',
  'footer.license': 'Codice rilasciato con licenza EUPL-1.2.',
  'footer.source': 'Codice sorgente',
} as const;
