# M4 — Luoghi e punti di interesse (v0.5.0, 2026-12-07)

## In sintesi

La scena ora ha dei **luoghi**: la Basilica di San Sebastiano, il Corso Vittorio Emanuele e la Basilica di San Paolo Apostolo. Ognuno è descritto da file di dati, senza codice:

- `place.json` contiene posizione, monumento, inquadrature e punti di interesse;
- un testo per lingua contiene i nomi e le descrizioni.

Le due chiese compaiono come **segnaposto procedurali** generati dal motore. Un modello GLB vero li sostituirà appena sarà nella cartella dei modelli, e `assets:build` porta un export di Blender a quel file, ottimizzato e validato.

I **punti di interesse** sono selezionabili in due modi equivalenti:

- con un tocco sul loro marcatore nella scena;
- dall'elenco "Percorso di visita" sotto la scena, anche da tastiera e con un lettore di schermo.

## Cosa è stato fatto

| Tappa | Contenuto | PR |
|---|---|---|
| M4.1 Schemi dei contenuti | `PlaceSchema` e `PlaceTextSchema` (Zod, con JSON Schema esportati); `npm run content:check` stampa ogni problema come `file:riga: messaggio`: riferimenti, traduzioni, immagini, Markdown senza HTML né link pericolosi ([ADR-0017](../adr/0017-modello-dei-contenuti-dei-luoghi.md)) | #31 |
| M4.2 Dati dei tre luoghi | Posizioni ed edifici da OSM, azimut delle facciate dalle impronte, quote dal DEM; inquadrature d'arrivo con test visivo; POI sulle due chiese; testi brevi in italiano e inglese | #32 |
| M4.3 Segnaposto | Generatore `church-baroque` nel motore: facciata a ordini, timpano o torre centrale, navata, campanile, cupola facoltativa; una geometria e una draw call per monumento, posata sul terreno con una fondazione; l'edificio OSM sostituito viene tolto dalla pipeline ([ADR-0018](../adr/0018-segnaposto-procedurali-dei-monumenti.md)) | #33 |
| M4.4 Sostituzione con GLB | Manifest dei modelli generato in build; segnaposto subito e modello al suo arrivo, con `dispose` del segnaposto; `assets:build` con glTF-Validator, gltfpack, KTX2 e meshopt; script di Blender con le regole testate da pytest ([ADR-0019](../adr/0019-sostituzione-dei-segnaposto-con-modelli-glb.md)) | #34 |
| M4.5 POI e selezione | Marcatori sprite, tocco distinto dal trascinamento, raggio dalla camera ed evento `poi:selected`; elenco dei luoghi e dei POI generato in build; percorso precedente/successivo ad anello; tasti `[` `]` ([ADR-0020](../adr/0020-punti-di-interesse-e-percorso-di-visita.md)) | #35 |

## Riscontri visivi

Le immagini vengono tutte dal container Docker dei test visivi (Chromium con SwiftShader, tempo congelato, DPR 1). Cinque sono immagini di riferimento dei test. Le tre del percorso sono state scattate nello stesso ambiente per questo devlog. Pulsanti e attribuzione sopra la scena sono nascosti, come nei test.

![Vista dall'alto delle tre zone: il Corso in diagonale, Piazza del Popolo in basso e Piazza San Paolo in alto a destra, con due gruppi di dischetti chiari sulle due chiese](img/m4/world-overview.png)

*Vista d'insieme* (bookmark `overview`). I marcatori dei POI hanno sempre la stessa dimensione: da qui quelli di ogni chiesa si sovrappongono (limite noto, ADR-0020).

![Inquadratura d'arrivo a San Sebastiano: la facciata a ordini con il corpo centrale delle campane, tre dischetti chiari sulla facciata e sul sagrato, edifici intorno](img/m4/place-san-sebastiano-arrival.png)

*Basilica di San Sebastiano*, inquadratura d'arrivo. Il segnaposto ha la facciata a tre ordini, e il terzo, un corpo centrale, ospita le campane. I tre marcatori sono la basilica, la cella campanaria e la scalinata.

![Inquadratura d'arrivo a San Paolo: il segnaposto della chiesa con torre centrale su Piazza San Paolo, tre dischetti sulla facciata](img/m4/place-san-paolo-arrival.png)

*Basilica di San Paolo Apostolo*, inquadratura d'arrivo, con i marcatori di basilica, cella campanaria e portico.

![Il Corso Vittorio Emanuele visto dall'alto in lunghezza: la carreggiata dritta fra i blocchi degli edifici, verso ovest](img/m4/place-corso-vittorio-emanuele-arrival.png)

*Corso Vittorio Emanuele*: un luogo senza monumento né POI, per ora. L'elenco lo dice invece di restare vuoto.

![Primo piano della torre centrale di San Paolo: il dischetto della cella campanaria è arancione e più grande, quello sotto è chiaro](img/m4/poi-san-paolo-bell-chamber.png)

*POI selezionato*: la cella campanaria di San Paolo, scelta dall'elenco. La camera la inquadra a 30 m, dalla direzione dell'inquadratura d'arrivo, e il marcatore cambia colore **e** dimensione.

![Primo piano della facciata di San Sebastiano: il dischetto della basilica è arancione, quello della cella campanaria sopra è chiaro](img/m4/poi-san-sebastiano-basilica.png)

*POI di tipo monumento*: la Basilica di San Sebastiano, inquadrata a 70 m.

![La sezione "Percorso di visita": pulsanti Luogo precedente e Luogo successivo, l'elenco dei tre luoghi con San Paolo evidenziato, e i punti di interesse di San Paolo con Cella campanaria evidenziato](img/m4/tour-list.png)

*Il percorso nella pagina*, nello stesso stato della scena qui sopra. Il luogo corrente ha `aria-current="step"`, il POI scelto `aria-pressed="true"`: lo stato si legge con lo sfondo, il bordo e il grassetto, non solo con il colore.

![Scena di prova: piano, solidi, un pilastro con texture in primo piano e, in fondo, il segnaposto di una piccola chiesa con campanile](img/m4/test-scene.png)

*Scena di prova del motore*: il pilastro ha un GLB e mostra il modello (meshopt + KTX2); la cappella in fondo non ce l'ha e mostra il segnaposto. Una sola build copre i due rami della sostituzione.

## Misure

| Voce | Valore | Budget |
|---|---|---|
| Luoghi / monumenti / punti di interesse | 3 / 2 / 6 | — |
| Segnaposto di una chiesa | 118 triangoli, 1 draw call | modello: ≤ 60 000 triangoli, ≤ 16 draw call |
| Frame alla vista d'insieme | 17 draw call (9 layer, 2 monumenti, 6 marcatori), 14 170 triangoli | ≤ 100 e ≤ 300 000 |
| Mondo intero (tre zone) | 0,25 MiB | 20 MiB |
| Modello di prova `test-pillar.glb` | 13 KiB, 1 draw call, 12 triangoli | 3 MiB |
| Chunk del viewer (motore + Three.js, gzip) | 201,8 KiB (era 194,2 a fine M3) | — |
| JavaScript iniziale della pagina Esplora (gzip) | 2,2 KiB | 30 KiB |
| `dist/` totale | 1,67 MiB | 25 MiB |
| Test | Vitest 644, e2e 126 (desktop e mobile), pytest 311, visivi 12 | — |

Il parser YAML dei testi lavora solo in build: nel bundle del browser non c'è (verificato).

## Cosa ho imparato / concetti 3D introdotti

- [Generazione procedurale](../glossary-3d.md#generazione-procedurale) e [solido chiuso](../glossary-3d.md#solido-chiuso): un edificio si compone di solidi convessi in una geometria sola, chiusi verso l'esterno. I parametri sono dati, quindi stessi parametri, stessa geometria.
- [Fondazione](../glossary-3d.md#fondazione): il segnaposto scende fino al punto più basso del suolo sotto l'impronta, così sul pendio di Piazza San Paolo non resta sospeso.
- [Texture e mipmap](../glossary-3d.md#texture-e-mipmap) e [spazio colore](../glossary-3d.md#spazio-colore-e-tone-mapping): le texture di colore vanno in sRGB (ETC1S), quelle di dati (normali, rugosità) in lineare (UASTC). Una texture usata in tutti e due i modi è un errore della scena.
- [Compressione: meshopt e KTX2](../glossary-3d.md#compressione-meshopt-e-ktx2): le texture restano compresse anche nella memoria della GPU, non solo nel download.
- [Sprite e billboard](../glossary-3d.md#sprite-e-billboard): un quadrato sempre rivolto alla camera, di dimensione fissa in pixel, disegnato sopra a tutto.
- [Raycasting](../glossary-3d.md#raycasting): dal punto toccato alle coordinate normalizzate (−1…1), poi un raggio dalla camera, poi la prima intersezione. È una query spaziale lungo una linea.

## Problemi e soluzioni

- **`@gltf-transform/functions` escluso** (porta con sé `sharp`, un pacchetto nativo con script di installazione): l'ottimizzazione usa gltfpack, la versione WebAssembly ufficiale di meshoptimizer, senza dipendenze.
- **Il validatore non conosce meshopt né KTX2**: la validazione è divisa in tre momenti. Il sorgente si valida prima della compressione, il risultato di gltfpack quando i vertici sono ancora leggibili, e alla fine il file finale.
- **gltfpack unisce materiali identici**: nei test i materiali hanno colori diversi, altrimenti il conteggio delle draw call non provava nulla.
- **Il segnaposto della cappella di prova copriva la vista "nord"** della scena di prova: è stato spostato fuori da quell'inquadratura, che è rimasta identica al pixel.
- **Id dei POI ripetuti**: `basilica` e `bell-chamber` esistono in entrambe le chiese. Nel motore l'id diventa `<luogo>/<poi>`.
- **Marcatori dentro gli edifici**: un dettaglio sul fianco della chiesa sarebbe nascosto dalla chiesa stessa. Gli sprite ignorano il depth buffer.
- **Parentesi quadre sulla tastiera italiana**: si scrivono con Option o AltGr, che il browser vede come modificatori. Il tasto si riconosce dal carattere prodotto, e Cmd + `[` resta al browser.
- **E2E del tocco sul marcatore**: dopo un clic sull'elenco la pagina scorre e il canvas può uscire dal viewport. Il test riporta il canvas in vista e sceglie un marcatore non coperto da altri elementi.

## Decisioni

- [ADR-0017](../adr/0017-modello-dei-contenuti-dei-luoghi.md) — modello dei contenuti dei luoghi e `content:check`
- [ADR-0018](../adr/0018-segnaposto-procedurali-dei-monumenti.md) — segnaposto procedurali dei monumenti
- [ADR-0019](../adr/0019-sostituzione-dei-segnaposto-con-modelli-glb.md) — sostituzione con modelli GLB e pipeline degli asset
- [ADR-0020](../adr/0020-punti-di-interesse-e-percorso-di-visita.md) — punti di interesse e percorso di visita

## Limiti noti

- **Misure stimate**: le dimensioni delle chiese e l'azimut della facciata di San Paolo (155,6°) sono ricavati dalle impronte OSM, non da un rilievo (`content/README.md`).
- **Nessun modello vero**: le chiese sono segnaposto. Gli script di Blender non sono ancora stati eseguiti in Blender, e Git LFS si decide al primo modello.
- **Marcatori sovrapposti** nella vista d'insieme; una draw call per marcatore (6 oggi).
- **Scheda del POI** (descrizione, link alla pagina completa) rimandata a M6: per ora un POI scelto si inquadra e si evidenzia.
- **Piazze** ancora assenti dal layer delle strade (da M3).

## Prossimi passi

- **M5 — Atmosfera** (`v0.6.0`):
  - la guida di stile visiva (palette, materiali, riferimenti fotografici) da approvare;
  - poi luce mediterranea, nebbia e cielo, tone mapping;
  - ombre per livello di qualità.
- Da fare con il proprietario:
  - misure e azimut delle chiese;
  - un primo modello da Blender, che collauda gli script;
  - prova su un telefono reale (*fatta il 2026-12-07*: tutto funziona).
