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
    'Anteprima tecnica: per ora la scena mostra il terreno, gli edifici e le strade intorno a tre luoghi di Palazzolo; chiese e monumenti arriveranno più avanti.',
  'explore.canvasLabel':
    'Scena 3D di Palazzolo Acreide sotto un cielo azzurro: tre riquadri del centro storico intorno a Piazza del Popolo, al Corso Vittorio Emanuele, che va verso ovest, e a Piazza San Paolo, circa 300 metri più a nord. Su un terreno color terra, gli edifici sono blocchi chiari dalle forme semplici, le vie nastri grigi e i percorsi pedonali nastri più chiari. Chiese e monumenti non ci sono ancora.',
  'explore.loading': 'Caricamento della scena 3D…',
  'explore.loadingEngine': 'Passo 1 di 2: download del motore 3D',
  'explore.loadingScene': 'Passo 2 di 2: avvio della scena e caricamento dei modelli',
  'explore.ready': 'La scena 3D è pronta.',
  'explore.unsupported':
    'Questo browser non può mostrare la scena 3D (serve WebGL2). Puoi comunque leggere i contenuti del sito.',
  'explore.error': 'Non è stato possibile avviare la scena 3D. Prova a ricaricare la pagina.',
  'explore.noscript': 'La scena 3D richiede JavaScript.',
  'explore.textVersionLink': 'Leggi la versione testuale',
  'explore.textVersion': 'Versione testuale',
  'explore.textVersionIntro': 'Ciò che mostra la scena 3D, senza bisogno della grafica.',
  'explore.textVersionPlaces':
    'Le schede dei luoghi, leggibili anche senza 3D, arriveranno con i prossimi aggiornamenti del sito.',
  'explore.backHome': 'Torna alla home',
  'explore.views': 'Inquadrature',
  'explore.view.overview': 'Vista d’insieme',
  'explore.view.north': 'Verso il nord',
  'explore.hint':
    'Trascina per ruotare la vista. Per spostarti usa due dita o il tasto destro del mouse; per avvicinarti pizzica lo schermo o usa la rotella. Con la scena selezionata puoi usare anche la tastiera: premi ? per l’elenco dei comandi.',
  'explore.helpOpen': 'Comandi',
  'explore.helpTitle': 'Come muoversi nella scena',
  'explore.helpPointer': 'Mouse e touch',
  'explore.helpKeyboard': 'Tastiera',
  'explore.helpKeyboardIntro': 'Seleziona prima la scena, con il tasto Tab o con un clic.',
  'explore.helpRotate': 'Ruotare la vista',
  'explore.helpMove': 'Spostarsi',
  'explore.helpZoom': 'Avvicinarsi e allontanarsi',
  'explore.helpOpenThis': 'Aprire questa finestra',
  'explore.helpCloseThis': 'Chiudere questa finestra',
  'explore.helpDrag': 'Un dito o tasto sinistro del mouse',
  'explore.helpTwoFingers': 'Due dita o tasto destro del mouse',
  'explore.helpPinch': 'Pizzico o rotella del mouse',
  'explore.helpArrows': 'Frecce',
  'explore.helpShiftArrows': 'Maiusc + frecce, oppure W A S D',
  'explore.helpPlusMinus': '+ e −',
  'explore.helpClose': 'Chiudi',
  'explore.creditsTerrain': 'Terreno:',
  'explore.tour': 'Percorso di visita',
  'explore.tourPlaces': 'Luoghi',
  'explore.tourPrevious': 'Luogo precedente',
  'explore.tourNext': 'Luogo successivo',
  'explore.tourHint':
    'Scegli un luogo per vederne i punti di interesse. Nella scena puoi anche toccare i segni tondi.',
  'explore.pois': 'Punti di interesse',
  'explore.noPois': 'Per questo luogo non ci sono ancora punti di interesse.',
  'explore.announcePlace': 'Luogo:',
  'explore.announcePoi': 'Punto di interesse:',
  'explore.helpTap': 'Clic o tocco su un segno tondo',
  'explore.helpSelectPoi': 'Scegliere un punto di interesse',
  'explore.helpBrackets': '[ e ]',
  'explore.helpPlaces': 'Luogo precedente e successivo',
  'footer.license': 'Codice rilasciato con licenza EUPL-1.2.',
  'footer.source': 'Codice sorgente',
} as const;
