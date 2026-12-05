# ADR-0003: Sistema di coordinate

- **Stato:** Accettato (2026-12-04)
- **Data:** 2026-12-04
- **Collegati:** [data-pipeline.md](../data-pipeline.md), [glossario: sistemi di coordinate](../glossary-3d.md#sistema-di-coordinate)

## Contesto

Dati con sistemi di riferimento diversi devono finire nella stessa scena:

- OpenStreetMap: longitudine/latitudine **WGS84** (EPSG:4326), gradi;
- TINITALY: **UTM fuso 32N** WGS84 (EPSG:32632), metri;
- DTM SITR: sistema nazionale/regionale (da verificare sul metadato, probabilmente UTM fuso 33N);
- Three.js: spazio cartesiano **destrorso, Y verso l'alto**, unità arbitrarie;
- glTF/Blender: metri; Blender Z-up, glTF Y-up (l'esportatore converte).

Problema numerico: le coordinate UTM valgono centinaia di migliaia (Est) e milioni (Nord) di metri. La GPU lavora in `float32` (circa 7 cifre significative): a 4 100 000 m la precisione è dell'ordine del **mezzo metro**, quindi vertici che "tremano" (*jitter*) e z-fighting. Serve un'origine locale vicina all'area.

Palazzolo Acreide (≈ 14,90° E) cade nel **fuso UTM 33** (12°–18° E).

## Opzioni considerate

1. **Lavorare in WGS84 e convertire in browser**: costoso, impreciso per distanze/aree, logica geodetica nel client.
2. **UTM 33N (EPSG:32633) + origine locale fissa, conversione in pipeline**: tutti i dati vengono riproiettati offline in metri; il client vede solo coordinate locali piccole.
3. **Sistema ufficiale italiano RDN2008 / UTM 33N (EPSG:6708)**: più "corretto" per la cartografia nazionale; differenza con WGS84 dell'ordine del metro, irrilevante per una visualizzazione e fonte di confusione con OSM (WGS84).
4. **Piano tangente locale ENU** (East-North-Up) centrato sull'origine: geodeticamente il più pulito, ma meno strumenti pronti e nessun vantaggio reale su un'area di pochi km.

## Decisione

**Opzione 2.**

- **CRS di lavoro**: WGS 84 / UTM fuso 33N, **EPSG:32633**. Tutta la pipeline Python riproietta i dati qui.
- **Origine della scena**: un punto fisso definito nel file di configurazione del mondo (`content/world.json`), proposto al centro di Piazza del Popolo, con coordinate UTM arrotondate al metro e una quota di riferimento (es. 650 m s.l.m.). Valori esatti fissati in M2 dai dati OSM/DEM.
- **Mappatura assi** (UTM → scena Three.js):
  - `x_scena = Est − Est_origine` (verso Est)
  - `y_scena = quota − quota_origine` (verso l'alto)
  - `z_scena = −(Nord − Nord_origine)` (verso **Sud**: Three.js è destrorso con Y in alto, quindi se X punta a Est, il Nord è −Z)
- **Unità**: 1 unità di scena = **1 metro**. Gli angoli di orientamento nei contenuti sono in gradi, **azimut geografico** (0° = Nord, senso orario), convertiti nel motore.
- **Unico punto di verità per la conversione**: in TypeScript `src/engine/geo/` (funzioni pure, testate) e in Python `pipeline/palazzolo_pipeline/geo.py` (stessa convenzione, testata con gli **stessi vettori di test** in un file JSON condiviso `tests/fixtures/geo-vectors.json`).

### Valori fissati (M2.1, 2026-12-05)

- **Origine**: Est **491 489 m**, Nord **4 101 732 m** (EPSG:32633). È il centro del riquadro (*bounding box*) dell'area OSM di Piazza del Popolo (`way/295517051`, lon 14,9042656°, lat 37,0617953°), convertito con pyproj e arrotondato al metro. Il punto OSM è registrato in `content/world.json`; un test ricalcola la conversione e fallisce se file e punto non coincidono.
- **Quota di riferimento**: **670 m s.l.m.**, la quota ufficiale del comune. È una costante convenzionale, non la quota del suolo in piazza: serve solo a tenere piccoli i valori di `y`. Il terreno (M2.2–M2.4) avrà quindi in piazza una `y` vicina a zero ma non necessariamente nulla. Non dipendere dal DEM evita di spostare l'intera scena quando cambia la fonte del terreno.
- **Azimut → rotazione**: `rotation.y = −azimut` (in radianti), normalizzata in (−π, π]. Un oggetto che a rotazione zero guarda verso −Z (Nord) viene così orientato verso l'azimut. Le direzioni orizzontali seguono `(sin a, 0, −cos a)`.
- **Vettori condivisi**: `tests/fixtures/geo-vectors.json`, letti sia da `pipeline/tests/test_geo.py` sia da `src/engine/geo/coordinates.test.ts`.

## Conseguenze

- Il client non contiene librerie di proiezione (nessun `proj4` nel bundle): converte solo da UTM a locale con sottrazioni. Per posizionare un POI dato in lat/lon, la conversione avviene in **build** (pipeline o script di validazione dei contenuti).
- Precisione sub-millimetrica nell'area (coordinate locali entro ±5 km).
- Se il mondo si estendesse molto oltre l'area (decine di km), servirà un *floating origin* o più origini per zona: segnale per un nuovo ADR.
- La convenzione Nord = −Z è controintuitiva: è documentata nel glossario e coperta da test ("un punto a Nord dell'origine ha z < 0").
