# Visione

## Perché

Palazzolo Acreide fa parte dal 2002 del sito UNESCO delle *Città tardo barocche del Val di Noto*, ma molte persone ne conoscono solo il nome. Un'esplorazione 3D nel browser permette di "camminare" tra le sue piazze e chiese prima di arrivarci, di riscoprirle da cittadini e di usarle a scuola, senza installare nulla e anche da smartphone.

## Obiettivi

1. **Prototipo** (questo perimetro): dimostrare a uno studio che collabora con il Comune che l'idea funziona, con qualità da produzione, su tre luoghi del centro storico.
2. **Prodotto**: se approvato, estendere l'esperienza a tutto il centro storico e all'area archeologica di Akrai, con contenuti curati, multilingua e accessibili, gestibili da redattori.

## Destinatari e casi d'uso

| Destinatario | Bisogno | Caso d'uso principale |
|---|---|---|
| **Turisti** (italiani e stranieri) | Decidere se e come visitare; orientarsi | Dal telefono, prima o durante la visita, esplora le piazze e legge le schede dei monumenti in inglese |
| **Cittadini** | Riscoprire il proprio patrimonio; condividerlo | Condivide il link alla pagina di San Sebastiano con amici e parenti all'estero |
| **Scuole** | Materiale didattico su barocco, terremoto del 1693, storia locale | L'insegnante proietta in classe la scena, salta da un luogo all'altro e usa le pagine testuali per lo studio |
| **Comune / studio** | Promozione turistica, comunicazione istituzionale, conformità normativa | Valuta il prototipo; in seguito pubblica nuovi contenuti tramite CMS |
| **Persone con disabilità** | Accesso equivalente ai contenuti | Usa le pagine non-3D con lettore di schermo, o la scena 3D da tastiera |

## Perimetro del prototipo

**Dentro**

- Piazza del Popolo con la Chiesa di San Sebastiano.
- Piazza San Paolo con la Chiesa di San Paolo.
- Corso Vittorio Emanuele come asse di collegamento.
- Terreno reale (DEM) e edifici del contesto generati da OpenStreetMap.
- Monumenti come **segnaposto procedurali**, sostituiti dai modelli Blender man mano che sono pronti.
- Navigazione desktop e touch; salto tra luoghi e punti di interesse.
- Schede informative sui punti di interesse, in italiano e inglese.
- Pagine HTML equivalenti, non-3D, per ogni luogo.
- Pagine di crediti/attribuzioni, privacy essenziale, dichiarazione di accessibilità (bozza).
- Deploy pubblico su CDN con header di sicurezza.

**Fuori (prodotto completo o da valutare)**

- Teatro Greco e area archeologica di Akrai (servono autorizzazioni del Parco Archeologico regionale).
- Altri luoghi (es. Chiesa Madre, Chiesa dell'Immacolata, Casa-museo, Palazzo Judica…).
- Passeggiata in prima persona a livello strada.
- Tour guidati, audioguide.
- CMS per redattori, analytics.
- Interni delle chiese.
- Lingue oltre italiano e inglese.
- Modalità realtà aumentata/virtuale.

## Criteri di successo del prototipo

- Si apre da un link su uno smartphone di fascia media e mostra la prima scena in pochi secondi con una connessione 4G (budget in [performance.md](performance.md)).
- Fluido (≥ 30 FPS stabili) sul dispositivo di riferimento.
- Un utente da tastiera o con lettore di schermo può raggiungere tutti i contenuti (scena 3D o pagine alternative).
- Nessun cookie, nessun tracciamento, nessuna risorsa da terzi.
- Tutti i dati e gli asset hanno una licenza compatibile e un'attribuzione tracciata.
- Lo studio riceve: link alla demo, breve presentazione, documentazione tecnica, roadmap del prodotto.

## Principi di prodotto

- **Rispetto del luogo**: stile low-poly curato e coerente (pietra calcarea chiara, tetti in coppi, luce mediterranea), senza pretesa di fotorealismo. Meglio sobrio e corretto che spettacolare e impreciso.
- **Contenuti affidabili**: fonti citate nelle schede; revisione storica dei testi prima della pubblicazione (da concordare con lo studio).
- **Leggero e inclusivo**: funziona su telefoni non recenti e connessioni lente; chi non può usare il 3D non perde informazioni.
