# ADR-0020: Punti di interesse, selezione e percorso di visita

- **Stato:** Accettato (2026-12-07)
- **Data:** 2026-12-07
- **Decisori:** sviluppo (decisione non bloccante: nessuna dipendenza nuova, tutto interno e reversibile)
- **Collegati:** [roadmap M4.5](../roadmap.md), [ADR-0007](0007-controlli-della-camera.md), [ADR-0017](0017-modello-dei-contenuti-dei-luoghi.md), [ADR-0018](0018-segnaposto-procedurali-dei-monumenti.md), [architettura §9](../architecture.md#9-navigazione-e-input) e [§10](../architecture.md#10-interfaccia-overlay-e-accessibilità), [accessibilità](../accessibility.md)

## Contesto

I luoghi (ADR-0017) hanno già i loro punti di interesse in `place.json`: per ognuno l'id, il tipo (`monument`, `detail`, `viewpoint`) e lo scostamento dal punto di riferimento del monumento, nel sistema del monumento (destra, su, avanti). I nomi e le descrizioni stanno nei testi per lingua. M4.5 deve renderli usabili:

- **M4.5.1**: un clic o un tocco sul POI nella scena lo seleziona, e il motore lo comunica con l'evento `poi:selected`;
- **M4.5.2**: un elenco dei POI fatto di pulsanti veri (il "DOM parallelo" di architecture.md §10), sincronizzato con la scena;
- **M4.5.3**: la navigazione fra i luoghi, con precedente/successivo ed elenco, da tastiera e da touch.

Restavano da decidere:

- come si vede un POI nella scena;
- come si distingue un tocco da un trascinamento della camera;
- chi decide che cosa succede dopo una selezione, il motore o l'app;
- come si identificano i POI, visto che gli id dei contenuti sono unici solo dentro un luogo;
- dove prendere i nomi dei pulsanti senza portare nel browser i testi di tutte le lingue.

## Opzioni considerate

**Aspetto del POI nella scena**

1. **Etichette HTML posizionate sopra il canvas** (CSS2DRenderer o posizionamento a mano).
   - Pro: testo nitido, accessibile per natura.
   - Contro: un elemento DOM da riposizionare a ogni frame per ogni POI; il testo si sovrappone e copre la scena. L'elenco accessibile lo fa già meglio, fuori dalla scena.
2. **Mesh 3D (sfere o coni) sui POI.**
   - Contro: rimpiccioliscono con la distanza e spariscono dentro gli edifici.
3. **Sprite di dimensione fissa sullo schermo** (scelta): un dischetto sempre rivolto alla camera, di 28 px CSS a qualunque distanza (`sizeAttenuation: false`).
   - Disegnato sopra a tutto (`depthTest: false`, `renderOrder` alto): un dettaglio sul retro della facciata resta visibile e selezionabile.
   - Una sola texture (un `DataTexture` disegnato in codice, nessun file) e due materiali condivisi: normale (`#fff4dc`) e selezionato (`#f2a23a`, scala ×1,35). Forma e colore cambiano insieme: non solo il colore distingue la selezione.
   - La scala si ricalcola al cambio di viewport, dalla matrice di proiezione: 28 px restano 28 px su ogni schermo.

**Tocco o trascinamento**

1. **Selezionare al `click`.**
   - Contro: `OrbitControls` gestisce i puntatori. Un trascinamento che finisce sul marcatore conterebbe come clic, e su touch il `click` arriva in ritardo o non arriva.
2. **Un sottosistema di picking sui pointer event** (scelta): `pointerdown` registra il punto, `pointerup` seleziona solo se il puntatore si è mosso al massimo 6 px (`TAP_SLOP_PX`), con il tasto principale e senza un secondo dito. Così un trascinamento fa ruotare la camera e non seleziona.
   - Poi: punto toccato → coordinate normalizzate → `Raycaster.setFromCamera` → intersezione con i soli sprite dei POI.
   - Le matrici del mondo si aggiornano prima del raggio: il tocco può arrivare prima del frame che le calcola.

**Chi decide dopo la selezione**

1. **Il motore**: seleziona, sposta la camera, apre la scheda.
   - Contro: il motore dovrebbe conoscere luoghi, inquadrature d'arrivo e testi, cioè i contenuti. Viola la regola "aggiungere un luogo = dati, mai motore".
2. **Meccanismo nel motore, politica nell'app** (scelta).
   - Il motore offre `selectPoi`, `poiPosition` e `goTo`. Con un tocco seleziona ed emette `poi:selected`; `selectPoi()` chiamato dall'app non emette, così non si creano cicli.
   - L'app ha la classe `Tour` (`src/app/explore/tour.ts`). Scegliere un luogo porta alla sua prima inquadratura (`bookmarks[0]`). Scegliere un POI lo inquadra dalla direzione dell'inquadratura d'arrivo, a 70 m (monumento), 30 m (dettaglio) o 20 m (belvedere). Se la zona del POI non è in scena, si va al luogo e il POI si raggiunge quando la zona arriva.
   - Clic sul marcatore, pulsante dell'elenco e tastiera passano dalle stesse regole: chi usa la scena e chi usa l'elenco arriva sempre allo stesso stato.
   - `Tour` non dipende né dal DOM né dal motore: riceve funzioni (`TourActions`) e si collauda con funzioni finte.

**Identità dei POI**

1. **L'id del contenuto così com'è.**
   - Contro: San Sebastiano e San Paolo hanno entrambi `basilica` e `bell-chamber`.
2. **`<luogo>/<poi>`** (scelta), costruito in un solo punto (`src/app/explore/poiId.ts`) e usato dalla scena, dal percorso e dalla pagina.

**Elenco della pagina**

1. **Costruirlo in JavaScript dai testi.**
   - Contro: il parser YAML e i testi di tutte le lingue finirebbero nel bundle del viewer, e servirebbe costruire HTML a runtime (docs/security.md).
2. **HTML completo dalla build** (scelta).
   - La pagina Esplora legge in build i testi del luogo nella sua lingua (`src/content/placeTexts.ts`, convalidati con lo schema di `content:check`) e genera i pulsanti con `data-place` e `data-poi`.
   - `tourView.ts` collega i clic e scrive solo attributi (`aria-current="step"`, `aria-pressed`, `hidden`) e il testo degli annunci, preso dai pulsanti stessi.

**Tasti**

`[` e `]` cambiano luogo con la scena a fuoco. Si guarda il carattere prodotto, non il tasto fisico: sulle tastiere italiane le parentesi quadre si scrivono con Option + è (Mac) o AltGr + è (Windows, che il browser vede come Ctrl + Alt), quindi quei modificatori sono accettati. Cmd + `[` (indietro nel browser) e Ctrl da solo restano al browser. La mappatura sta nell'app, non in `input/keyboard.ts`: il motore non conosce i luoghi.

## Decisione

POI come sprite di dimensione fissa, sempre visibili e registrati in `PoiMarkers` (di proprietà dell'`Engine`). Selezione con un tocco breve distinto dal trascinamento e raggio dalla camera. Nel motore solo il meccanismo, nell'app (`Tour`) la politica. Id `<luogo>/<poi>`. Elenco dei luoghi e dei POI generato in build e sincronizzato tramite attributi. Il percorso è un anello: dopo l'ultimo luogo viene il primo, così "precedente" e "successivo" non si disattivano mai mentre hanno il focus.

## Conseguenze

- Positive:
  - aggiungere un POI significa scrivere dati: una voce in `place.json` e il nome nei testi;
  - scena ed elenco sono equivalenti: chi non vede la scena ha gli stessi luoghi e gli stessi POI, con lo stato annunciato nella regione `role="status"` (WCAG 4.1.3);
  - il motore resta senza contenuti: `poi:selected` porta solo l'id;
  - le regole del percorso hanno test unitari; gli e2e cliccano sul marcatore alle coordinate date dalla sonda (`screenPosition`).
- Negative / costi accettati:
  - ogni marcatore è una draw call (6 in tutto oggi; il budget è 100). Con decine di POI converrà un unico `InstancedMesh` o `Points`;
  - nella vista d'insieme i marcatori dello stesso luogo si sovrappongono: 28 px fissi su un edificio che a quella distanza ne misura pochi. Un tocco lì seleziona quello più vicino alla camera;
  - le viste di riferimento dei test visivi mostrano i marcatori: le baseline del mondo sono cambiate;
  - la scheda del POI (descrizione, "Leggi la pagina completa") non c'è ancora: `Invio` su un POI sposta la camera e lo evidenzia, senza aprire nulla.
- Cosa ci farebbe rivedere la decisione:
  - molti POI per luogo: raggruppamento per distanza (un marcatore per luogo da lontano) e istanze;
  - marcatori sovrapposti a dettagli importanti della scena: trasparenza o dimensione in base alla distanza.
