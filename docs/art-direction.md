# Guida di stile visiva

- **Stato:** Bozza (M5.1), in attesa di approvazione del proprietario e dei riferimenti fotografici. Decisa e applicata l'ora del giorno (§2, M5.2).
- **Data:** 2026-12-07
- **Collegati:** [visione](vision.md#principi-di-prodotto), [roadmap M5](roadmap.md), [performance](performance.md), [accessibilità](accessibility.md), [pipeline degli asset](asset-pipeline.md), [glossario](glossary-3d.md)

Questa guida fissa come deve apparire la scena 3D: colori, materiali, luce, livello di dettaglio. Serve a due cose:

- dare un criterio a ogni scelta visiva di M5 (luce, ombre, materiali, arredi, vegetazione) e ai modelli Blender, così che il risultato sia coerente e non dipenda dal gusto del momento;
- rendere le scelte verificabili: ogni colore ha un valore, un ruolo e un punto del codice in cui si usa.

I valori segnati come **provvisori** vengono da conoscenze generali sul barocco del Val di Noto e dai colori già in scena; vanno confermati o corretti sulle foto del luogo (vedi [Riferimenti fotografici](#6-riferimenti-fotografici)).

## 1. Principi

1. **Rispetto del luogo prima dell'effetto** ([visione](vision.md#principi-di-prodotto)): low-poly curato, senza pretesa di fotorealismo. Meglio sobrio e corretto che spettacolare e impreciso. Chi conosce Palazzolo deve riconoscerla; chi non la conosce non deve ricevere un'idea sbagliata.
2. **Gerarchia**: il monumento è il soggetto, il contesto fa da sfondo. Gli edifici comuni sono più chiari e meno saturi delle chiese; le strade sono più scure degli edifici.
3. **Forme leggibili da lontano**: contano le masse e le linee che si riconoscono anche su un telefono (ordini della facciata, cornici, campanile, falde dei tetti). I dettagli fini (statue, capitelli, decorazioni) non diventano geometria.
4. **Una luce sola e credibile**: un sole nella posizione che può avere davvero a Palazzolo, un'ora del giorno fissa, nessuna luce "di scena" che non esiste.
5. **Leggerezza**: colore per vertice invece di texture per tutto ciò che si ripete; texture solo sui modelli dei monumenti, compresse KTX2 ([ADR-0019](adr/0019-sostituzione-dei-segnaposto-con-modelli-glb.md)). I budget di [performance.md](performance.md) valgono anche per lo stile.
6. **Accessibilità**: ciò che si sovrappone alla scena (marcatori, pulsanti) resta distinguibile su qualunque sfondo della scena (WCAG 1.4.11, contrasto ≥ 3:1 per i componenti) e non si affida solo al colore (WCAG 1.4.1).

## 2. Luce e ora del giorno

### Il vincolo della geografia

Palazzolo è a 37° di latitudine nord: il sole sta sempre a sud-est, sud o sud-ovest, e non arriva mai da nord. Le due facciate guardano in direzioni quasi opposte:

| Facciata | Direzione (`headingDeg`) | Quando prende il sole |
|---|---|---|
| San Paolo | 155,6° (sud-sud-est) | dalla mattina al primo pomeriggio, tutto l'anno |
| San Sebastiano | 9,4° (nord) | solo luce radente, d'estate, nelle prime ore del mattino e nelle ultime della sera |

Oggi la scena usa un sole da sud-ovest (azimut 229°, elevazione 53°), scelto in M2 per mostrare il rilievo del terreno: illumina la facciata di San Sebastiano da dietro, cosa che nella realtà non succede mai.

Posizioni del sole calcolate per la latitudine di Palazzolo (ora solare):

| Momento | Azimut | Elevazione | San Paolo | San Sebastiano |
|---|---|---|---|---|
| Equinozio, 10:30 | 146° | 48° | in piena luce | in ombra |
| Equinozio, 12:00 | 180° | 53° | in luce | in ombra |
| Estate, 8:00 | 87° | 37° | in luce, di sbieco | luce radente da est |
| Estate, 18:30 | 293° | 8° | in ombra | luce radente da ovest, molto bassa |

### Decisione: mattina d'estate (proprietario, 2026-12-07)

**Mattina d'estate, verso le 8:00: sole a est.** Nella scena (M5.2, [ADR-0021](adr/0021-luce-cielo-e-nebbia.md)) il sole sta dove si trova il 21 giugno alle 8:00 ora solare: azimut 87°, elevazione 37°. I motivi della proposta:

- È l'unica ora plausibile in cui **entrambe** le facciate ricevono sole: San Paolo di sbieco, San Sebastiano con una luce radente da sinistra, che fa risaltare ordini e cornici, la cosa più utile per uno stile low-poly.
- San Sebastiano è il primo luogo del percorso: è la prima immagine che si vede, conviene che non sia in ombra.
- Le ombre sono di media lunghezza, verso ovest: si leggono senza coprire mezza piazza.
- La luce del mattino è calda ma non arancione: il colore della pietra resta riconoscibile.

Alternativa scartata: **tarda mattina di un equinozio** (azimut ~146°, elevazione ~48°). Luce più "neutra" e ombre più corte, San Paolo frontale; San Sebastiano però resta in ombra, leggibile solo grazie alla luce del cielo.

Da evitare: un sole da nord o comunque non plausibile. A chi conosce il luogo salta all'occhio, e contraddice il principio 1.

### Componenti della luce (in uso da M5.2)

I valori stanno in `src/app/explore/atmosphere.ts`; il motore li riceve come `EnvironmentSettings` ([ADR-0021](adr/0021-luce-cielo-e-nebbia.md)).

| Componente | Ruolo | Valore | Stato |
|---|---|---|---|
| Sole (luce direzionale) | luce principale, ombre (M5.3) | `#ffecc8`, intensità 2,8, azimut 87°, elevazione 37° (fino a M5.1: `#fff4e0`, 2,4, da sud-ovest) | in uso; colore provvisorio |
| Cielo (luce emisferica) | riempie le ombre: una facciata in ombra non deve diventare nera | cielo `#dfeaf5`, suolo `#8c7b5a`, intensità 1,6 | in uso, invariata: l'ombra resta leggermente fredda, il rimbalzo dal suolo caldo |
| Sfondo | cielo dietro la scena, nella direzione in cui guarda la camera | gradiente dallo zenit `#8fb6d9` all'orizzonte `#dfe0d8`; sotto l'orizzonte il colore dell'orizzonte (fino a M5.1: tinta unita `#bcd4e6`) | in uso; colori provvisori |
| Nebbia | sfuma il lontano verso l'orizzonte | lineare da 800 a 3000 m, colore dell'orizzonte: nessun effetto sui luoghi, sfuma il terreno lontano della vista d'insieme | in uso |
| Tone mapping | dalla luce calcolata ai colori dello schermo | Khronos PBR Neutral | in uso, invariato: altera il meno possibile la tinta della pietra (`createRenderer.ts`) |

## 3. Palette

Valori sRGB (quelli di un selettore di colore). Nel codice e nei GLB la pipeline li converte in spazio lineare ([glossario: spazio colore](glossary-3d.md#spazio-colore-e-tone-mapping)).

### Pietra e costruito

| Ruolo | Colore | Stato | Dove si usa |
|---|---|---|---|
| Monumenti (segnaposto) | `#e2c78f` — calcare dorato | in uso | `src/engine/world/monumentLayer.ts` (`MONUMENT_COLOR`) |
| Edifici comuni, tono base | `#d6cbb3` — calcare chiaro / intonaco | in uso | `pipeline/palazzolo_pipeline/building_layer.py` |
| Edifici, variazioni (M5.4) | `#dccfb0` ocra chiaro · `#cfc6b5` grigio calce · `#d9c39a` miele | provvisori | colore per vertice, uno per edificio, scelto in modo deterministico dall'id |
| Tetti in coppi (M5.4) | `#a8643f` · `#9a5a3a` · `#b57a52` | provvisori | colore per vertice delle falde |

Regole:

- Gli edifici comuni restano **meno saturi e più chiari** dei monumenti: la chiesa si riconosce anche da lontano.
- Le variazioni degli edifici sono piccole (pochi punti di luminosità e tinta): servono a rompere l'uniformità, non a fare un quartiere arlecchino.
- Il monumento vero (GLB) può avere texture, ma il suo colore medio deve restare vicino a quello del segnaposto: lo scambio non deve sembrare un cambio di stagione.

### Suolo e strade

| Ruolo | Colore | Stato | Dove si usa |
|---|---|---|---|
| Terreno | `#968764` — terra chiara neutra | in uso | `pipeline/palazzolo_pipeline/terrain/build.py` |
| Carreggiata | `#6b6560` — basolato scuro | in uso | `pipeline/palazzolo_pipeline/roads.py` |
| Area pedonale, scalinate | `#b3a894` — lastricato chiaro | in uso | `roads.py` |
| Sentieri | `#9c8a6e` — terra battuta | in uso | `roads.py` |
| Piazze (quando arriveranno) | come l'area pedonale, salvo diverso riscontro dalle foto | da decidere | `roads.py` |

Il materiale reale delle pavimentazioni (basolato, lastricato, asfalto) è da verificare sulle foto: oggi i colori indicano il tipo di superficie, non il materiale.

### Vegetazione (M5.6)

| Ruolo | Colore | Stato |
|---|---|---|
| Chiome | `#6f7d4a` · `#5c6b3c` — verde oliva, poco saturo | provvisori |
| Tronchi | `#6b5642` | provvisorio |

Verdi poco saturi, da macchia mediterranea: un verde brillante da prato del nord Europa stonerebbe con la pietra.

### Sovrapposizioni e interfaccia

| Ruolo | Colore | Stato | Dove si usa |
|---|---|---|---|
| Marcatore POI, disco | `#fff4dc` | in uso | `src/engine/poi/PoiMarkers.ts` |
| Marcatore POI, anello | `#3a2a1a` | in uso | `PoiMarkers.ts` (texture del disco) |
| Marcatore POI selezionato | `#f2a23a`, scala ×1,35 | in uso | `PoiMarkers.ts` |
| Pagina: sfondo, testo, link, focus | `#fbf8f2`, `#1c1c1c`, `#7a3b12`, `#0b5cad` | in uso | `src/styles/global.css` |

Il carattere tipografico dell'interfaccia (Titillium Web auto-ospitato, come nei kit di Designers Italia) arriva con le pagine dei contenuti (M6).

**Contrasto dei marcatori** (WCAG 1.4.11, ≥ 3:1). Disco e anello lavorano in coppia: l'anello scuro stacca sui colori chiari, il disco chiaro su quelli scuri. Rapporti calcolati sui colori di base:

| Sfondo | Anello | Disco | Selezionato | Esito |
|---|---|---|---|---|
| Orizzonte e foschia `#dfe0d8` | 10,3 | 1,2 | 1,6 | ✓ (anello) |
| Zenit `#8fb6d9` | 6,5 | 1,9 | 1,0 | ✓ (anello) |
| Monumento `#e2c78f` | 8,4 | 1,5 | 1,3 | ✓ (anello) |
| Edifici `#d6cbb3` | 8,6 | 1,5 | 1,3 | ✓ (anello) |
| Area pedonale `#b3a894` | 5,9 | 2,1 | 1,1 | ✓ (anello) |
| Terreno `#968764` | 3,9 | 3,2 | 1,7 | ✓ |
| Carreggiata `#6b6560` | 2,4 | 5,3 | 2,7 | ✓ normale (disco); ✗ selezionato |

Il marcatore selezionato sopra una carreggiata scura non arriva a 3:1. È un caso raro (i POI stanno sui monumenti) e la selezione si riconosce anche dalla dimensione, ma con la nuova luce di M5.2 i rapporti vanno ricalcolati sui **pixel disegnati**, non sui colori di base: un colore in ombra è più scuro del suo valore nominale. Se il caso resta, si schiarisce il colore del selezionato (con una luminanza relativa di almeno 0,50 arriva a 3:1 anche sulla carreggiata; oggi è 0,45).

## 4. Materiali condivisi

Pochi materiali, condivisi da molti oggetti: ogni materiale diverso è una draw call in più ([glossario: draw call](glossary-3d.md#draw-call)).

| Materiale | Dove | Parametri | Note |
|---|---|---|---|
| Pietra degli edifici | layer `buildings`, uno per zona | ruvidità alta (~0,9), metallicità 0 | da M5.4 colore per vertice (variazioni e tetti) nello stesso materiale |
| Strade | layer `roads`, uno per zona | ruvidità 0,95, metallicità 0 | colore per vertice per genere (già così) |
| Terreno | layer `terrain` | ruvidità alta, metallicità 0 | colore uniforme finché non c'è un'ortofoto con licenza compatibile |
| Monumento (segnaposto) | uno per monumento | `#e2c78f`, ruvidità 0,85 | una draw call per monumento |
| Monumento (GLB) | modello Blender | PBR con texture KTX2 | ≤ 8 materiali, regole in [asset-pipeline.md](asset-pipeline.md) |
| Arredi e alberi (M5.5-M5.6) | `InstancedMesh`, uno per tipo | colore per istanza | una draw call per tipo |

Regole valide per tutti:

- **Metallicità 0** per pietra, intonaco, legno, terra: nella scena non c'è metallo visibile da lontano. Un `metallicFactor` lasciato a 1 rende un muro scuro e specchiante (problema già incontrato con un modello di prova in M4.4).
- **Spigoli vivi**: normali per faccia sugli edifici e sui segnaposto. Gli spigoli netti sono parte dello stile low-poly; le normali smussate li farebbero sembrare gonfi ([glossario: normali](glossary-3d.md#normali)).
- **Niente trasparenze** tranne i marcatori: costano (ordinamento, overdraw) e non servono.

## 5. Geometria e livello di dettaglio

| Elemento | Cosa diventa geometria | Cosa no | Budget |
|---|---|---|---|
| Monumento (segnaposto) | masse: ordini della facciata, cornici, timpano o torre, navata, campanile, cupola | aperture, statue, decorazioni | 1 draw call, ~120 triangoli oggi |
| Monumento (GLB) | in più: aperture principali, lesene, cornicioni, scalinate | statue e ornamenti fini (eventualmente texture o normal map) | ≤ 60 000 triangoli, ≤ 16 draw call, 3 MiB |
| Edifici comuni | LoD1: impronta estrusa, da M5.4 tetti a falde sugli edifici semplici | balconi, finestre, comignoli | per zona: ≤ 10 draw call, ≤ 30 000 triangoli |
| Arredi (lampioni, panchine) | sagoma riconoscibile | dettagli sotto i 10 cm | pochi triangoli per istanza, una draw call per tipo |
| Alberi | chioma a volumi + tronco | foglie | come gli arredi |

## 6. Riferimenti fotografici

Ancora da raccogliere: le foto le farà il proprietario. Servono a confermare i valori provvisori e a dare un riferimento ai modelli Blender.

| # | Soggetto | A cosa serve | Stato |
|---|---|---|---|
| 1 | Facciate di San Sebastiano e San Paolo: frontale da lontano (telefono dritto), tre quarti, lato | proporzioni dei segnaposto e dei modelli, numero di ordini, campanile | da fare |
| 2 | San Paolo nella sua piazza | conferma dell'orientamento della facciata (155,6°, oggi dedotto) | da fare |
| 3 | Materiali da vicino: pietra delle facciate, intonaci delle case, coppi, pavimentazioni | palette di pietra, edifici, tetti e strade | da fare |
| 4 | Viste larghe a livello strada: Piazza del Popolo, Piazza San Paolo, Corso, se possibile a ore diverse | luce, foschia, arredi, alberi | da fare |

Regole:

- Solo foto del proprietario o con licenza compatibile con l'uso pubblico e commerciale (CC0, CC BY), con l'attribuzione registrata ([data-pipeline.md](data-pipeline.md#licenze-e-attribuzioni)). Niente immagini prese dal web senza licenza.
- Se una foto entra nel repository: ridotta, senza metadati (posizione GPS compresa) e senza persone riconoscibili o targhe.
- I colori si prendono da zone in luce diffusa, non in pieno sole né in ombra profonda, e si annotano qui con la foto di provenienza.

## 7. Verifica

- **Test visivi**: ogni cambio di luce, colore o materiale aggiorna le immagini di riferimento in Docker con una revisione esplicita, con il prima/dopo nella PR ([testing.md](testing.md)).
- **Contrasto dei marcatori**: da ricalcolare dopo M5.2 sui pixel delle immagini di riferimento.
- **Budget**: `npm run check:budgets` e il conteggio delle draw call negli e2e.
- **Revisione del proprietario**: alla fine di M5 il devlog "prima/dopo" mostra le stesse inquadrature con la luce di M2 e quella nuova.

## 8. Decisioni aperte

| Decisione | Proposta | Chi decide |
|---|---|---|
| Ora del giorno | ✅ mattina d'estate, sole a est (§2), applicata in M5.2 | proprietario, 2026-12-07 |
| Palette di pietra, intonaci, coppi | valori provvisori (§3) | da confermare sulle foto |
| Pavimentazione delle piazze e del Corso | colori attuali per tipo di superficie | da confermare sulle foto |
| Una sola fonte per i colori condivisi da pipeline e motore | un file di configurazione letto da entrambi, al posto delle costanti sparse | sviluppo, con un ADR in M5.4, quando i colori per vertice degli edifici lo renderanno necessario |
