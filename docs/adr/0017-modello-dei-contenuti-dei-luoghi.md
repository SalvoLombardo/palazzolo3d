# ADR-0017: Modello dei contenuti dei luoghi e controllo `content:check`

- **Stato:** Accettato (2026-12-06)
- **Data:** 2026-12-06
- **Decisori:** sviluppo (decisione non bloccante: una sola dipendenza di sviluppo, già presente nell'albero delle dipendenze)
- **Collegati:** [roadmap M4.1](../roadmap.md), [ADR-0003](0003-sistema-di-coordinate.md), [ADR-0004](0004-contenuti-data-driven-validati-da-schema.md), [architettura: modello dei contenuti](../architecture.md#modello-dei-contenuti), [sicurezza](../security.md)

## Contesto

ADR-0004 ha deciso il formato: per ogni luogo un `place.json` per i dati e un Markdown per lingua per i testi, Zod come fonte di verità, JSON Schema esportati. Il modello in `architecture.md` era una bozza. M4.1 lo fissa e aggiunge `content:check`, che deve dare "errori leggibili con file e riga" per riferimenti, traduzioni, testi alternativi e HTML grezzo.

Restavano da decidere:

- in quali coordinate scrivere posizioni, monumenti, inquadrature e punti di interesse;
- dove mettere i testi brevi: nomi dei punti di interesse e testi alternativi;
- come ricavare la riga di un errore;
- come riconoscere l'HTML grezzo nel Markdown.

Vincoli:

- chi scrive i contenuti non è chi scrive il codice;
- i testi sono dati non fidati (docs/security.md, minaccia T3);
- aggiungere una lingua non deve toccare i file delle altre.

## Opzioni considerate

**Coordinate di posizione e monumento**

1. **Latitudine e longitudine** (WGS84), come in OSM e nelle mappe.
   - Contro: per passare alla scena serve una proiezione (Transverse Mercator) anche in TypeScript, con gli stessi vettori di test di pyproj. È codice di geodesia da mantenere.
2. **UTM 33N in metri** (scelta), come `world.json`.
   - Pro: si confronta subito con le zone, il motore ha già `utmToScene`, non dipende dall'origine della scena.
   - Contro: chi copia una posizione da una mappa deve convertirla. La pipeline lo fa già (`geo.py`), e l'elemento OSM di riferimento (`osm`) permette di ricontrollarla.

**Coordinate delle inquadrature**

1. **UTM più quota.**
   - Contro: nessuno strumento le mostra; si dovrebbero calcolare a mano.
2. **Coordinate di scena** (scelta): le stesse della `CameraView` del motore e del pannello di debug (`?debug`), da cui si copiano mentre si naviga.
   - Contro: cambiare l'origine della scena le invaliderebbe. È già un cambiamento distruttivo per ADR-0003.

**Posizione dei punti di interesse**

1. **Sempre in UTM.**
   - Contro: un dettaglio della facciata non seguirebbe il monumento quando se ne corregge l'ancoraggio o l'azimut.
2. **Due riferimenti con un discriminante** (scelta):
   - `monument`: `[destra, su, avanti]` in metri, nello spazio locale del monumento;
   - `map`: un punto UTM con l'altezza sopra il suolo, per i punti di vista.

**Testi brevi**

1. **Nomi dei punti di interesse e testi alternativi in `place.json`**, un campo per lingua.
   - Contro: aggiungere una lingua modifica ogni `place.json`, e i testi finiscono lontano da chi li traduce.
2. **Tutto il testo nel frontmatter del Markdown di ogni lingua** (scelta).
   - Pro: `place.json` non ha testi; una lingua nuova è un file nuovo per luogo.
   - Pro: `content:check` verifica che ogni lingua abbia il nome di ogni punto di interesse e le stesse immagini.

**Righe degli errori**

1. **`JSON.parse` e una ricerca testuale della chiave.**
   - Contro: fragile con chiavi ripetute in oggetti diversi (`id`, `easting`).
2. **Libreria `yaml`** (scelta).
   - Pro: JSON è un sottoinsieme di YAML 1.2, quindi lo stesso parser dà la posizione di ogni nodo di `place.json` e del frontmatter. Il percorso di un errore di Zod (`bookmarks[1].id`) diventa la riga della sua chiave.
   - Pro: serve comunque per leggere il frontmatter.
   - Pro: ISC, nessuna dipendenza, già nell'albero tramite Astro e Vite alla stessa versione (2.9.1). Diventa una dipendenza di sviluppo diretta, fissata, senza codice nuovo installato.

**HTML grezzo**

1. **Un parser Markdown** (quello di Astro, `satteri` 0.11, o `micromark`).
   - Contro: una dipendenza diretta da un parser giovane, o un parser in più, per sapere solo se c'è un `<` pericoloso.
2. **Controllo proprio, più severo del Markdown** (scelta, `scripts/lib/markdown-safety.ts`).
   - Regola: ogni `<` seguito da lettera, `/`, `!` o `?` è un errore, fuori da blocchi di codice, codice in linea, caratteri preceduti da `\` e autolink.
   - Pro: un falso positivo costa un `\<` a chi scrive; un HTML sfuggito costerebbe molto di più.
   - Lo stesso controllo vale per i link: sono ammessi solo `http:`, `https:`, `mailto:` e percorsi relativi, dopo aver decodificato le entità (`javascript&#58;`) e tolto i caratteri che il browser ignora.

## Decisione

- **Schemi** in `src/content/schema/`:
  - `place.ts`: `PlaceSchema`, `MonumentRefSchema`, `PlaceholderSpecSchema` (unione con `kind`, per ora `church-baroque`), `PoiSchema`, `CameraBookmarkSchema`;
  - `placeText.ts`: `PlaceTextSchema` (frontmatter: titolo, sommario, testi dei punti di interesse, immagini con testo alternativo obbligatorio);
  - `common.ts`: `UtmPointSchema`, `OsmElementSchema`.
- **Monumento ed edificio OSM** (aggiunto in M4.2): `monument.osm` indica l'edificio OSM che il monumento rappresenta, perché la pipeline lo tolga dal layer degli edifici estrusi (M4.3) e non resti un doppione sotto il segnaposto.
- **Regole dello stesso file** in `superRefine`, con il percorso del campo: identificativi unici, punti di interesse `monument` solo se c'è un monumento.
- **Misure plausibili**: le dimensioni dei segnaposto hanno limiti (per esempio facciata tra 4 e 60 m), per scartare errori di unità come centimetri o chilometri.
- **JSON Schema esportati**: `place.schema.json`, `place-text.schema.json`.
- **`npm run content:check`** (`scripts/content-check.ts`, logica in `scripts/lib/content-check.ts`) stampa `file:riga: messaggio` ed esce con 1 se trova problemi. Controlla:
  - lo schema di ogni file;
  - la cartella uguale allo `slug`;
  - la zona esistente, con luogo e ancoraggio del monumento dentro la zona;
  - `order` e `assetId` unici;
  - un testo per ogni lingua di `LOCALES`, con il nome di ogni punto di interesse e le stesse immagini;
  - i file delle immagini presenti;
  - il Markdown sicuro;
  - nessun file inatteso nella cartella del luogo.

  Gira in `npm run verify` e nel job Web della CI.

## Conseguenze

- Il motore non vede questi file: `app/` li tradurrà in descrittori per il motore (M4.2-M4.3). Il motore non importa da `content/`.
- **Test.**
  - Vitest sugli schemi (fixture valide e non valide).
  - Vitest su `content:check`: una fixture valida, e un caso per ogni tipo di errore, ciascuno con file e riga esatti.
  - Vitest sul controllo del Markdown, con tentativi di aggiramento: entità, maiuscole, autolink, tabulazioni codificate, entità fuori da Unicode.
  - Un test controlla anche i contenuti veri.
- **Limiti.**
  - Il controllo del Markdown non sostituisce la sanificazione al rendering (M6): è la prima difesa, non l'unica.
  - Un blocco di codice indentato di quattro spazi non viene riconosciuto come codice: un `<` al suo interno va scritto `\<`.
- **Da rivedere se:** i contenuti arriveranno da un CMS. Lo stesso controllo potrà girare sul suo output, perché lavora su un elenco di file in memoria.
