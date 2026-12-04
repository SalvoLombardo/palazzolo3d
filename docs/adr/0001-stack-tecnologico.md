# ADR-0001: Stack tecnologico

- **Stato:** Accettato (2026-12-04)
- **Data:** 2026-12-04
- **Decisori:** Salvatore Lombardo (proprietario), Claude (proposta)
- **Collegati:** [ADR-0002](0002-renderer-webgl2-con-percorso-webgpu.md), [ADR-0004](0004-contenuti-data-driven-validati-da-schema.md), [ricerca §2](../research/best-practices.md#2-threejs-vanilla-vs-alternative)

## Contesto

Dobbiamo scegliere le tecnologie per un'esperienza 3D nel browser che:

- giri bene su smartphone di fascia media, senza installazioni;
- cresca da un prototipo (3 luoghi) a un prodotto (molti luoghi, multilingua, CMS, audioguide);
- sia **manutenibile e leggibile** da uno sviluppatore backend esperto (Python, cloud) ma nuovo alla grafica 3D e con TypeScript di base, che studierà il codice;
- includa, oltre alla scena 3D, **pagine HTML accessibili e indicizzabili** (alternativa non-3D, crediti, privacy, dichiarazione di accessibilità) in più lingue;
- abbia una pipeline dati geografici (OSM, DEM) riproducibile.

Lo stack si divide in quattro strati: **motore 3D**, **guscio del sito**, **tooling**, **pipeline dati/asset**.

## Opzioni considerate

### Motore 3D

1. **Three.js "vanilla" + TypeScript** — libreria di rendering più diffusa sul web. Pro: ecosistema e materiale didattico enormi, controllo totale delle prestazioni, strumenti glTF di riferimento costruiti attorno ad essa, bundle contenuto. Contro: l'architettura dell'applicazione va costruita da noi.
2. **React Three Fiber** — Three.js in forma dichiarativa React. Pro: componenti riusabili, ecosistema pmndrs, `@react-three/a11y`. Contro: richiede di imparare React *e* Three.js insieme; il modello di riconciliazione nasconde ciò che accade allo scene graph (male per lo studio); facile introdurre re-render costosi su mobile; v10 ancora in alpha.
3. **Babylon.js** — motore completo. Pro: molte funzioni incluse, inspector, supporto Microsoft. Contro: bundle più grande, funzioni di cui non abbiamo bisogno, meno materiale specifico per cartografia/glTF pipeline.
4. **PlayCanvas / Needle Engine** — motori con editor. Contro: il lavoro si sposta nell'editor, meno codice revisionabile, lock-in più alto.

### Guscio del sito

1. **Vite multi-pagina + prerendering fatto a mano** — zero dipendenze in più, ma da scrivere: routing per lingua, generazione pagine da Markdown, validazione contenuti, sitemap.
2. **Astro (v6)** — generatore di siti statici su Vite. Pro: *content collections* validate con Zod, routing i18n integrato, HTML statico con zero JS dove non serve, isole di JS solo dove servono (la pagina "Esplora" con il canvas). Template simili a HTML/Jinja: familiari a un backend. Contro: una dipendenza importante in più; un nuovo strumento da imparare.
3. **Next.js / SvelteKit / Nuxt** — pensati per app con server o UI molto reattive: complessità non necessaria.

### Tooling

- Linguaggio: **TypeScript** in modalità `strict` (+ `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- Bundler/dev server: **Vite 8** (incluso in Astro).
- Package manager: **npm** (già installato, nessuno strumento in più da imparare; lockfile `package-lock.json`).
- Runtime: **Node.js LTS attiva** (26 al momento dell’accettazione, vedi nota sotto).
- Lint/format: **ESLint** (flat config, `typescript-eslint` con regole *type-checked*) + **Prettier**. Alternativa valutata: Biome (un solo strumento, più veloce) — scartata per ora perché il supporto ad Astro e le regole che richiedono informazioni di tipo sono meno complete.

### Pipeline dati e asset

- **Python** (3.14 all’accettazione, vedi nota) gestito con **uv** (lockfile `uv.lock`), librerie `pyproj`, `rasterio`, `shapely`, `numpy`, `trimesh`; lint/format con **ruff**, type checking con **mypy** strict.
- **glTF Transform** (Node) per l'ottimizzazione degli asset GLB.
- **Blender** (versione corrente) + script Python `bpy` per i monumenti.

## Decisione

1. **Motore 3D: Three.js vanilla in TypeScript strict**, organizzato in moduli con ciclo di vita esplicito (vedi [architecture.md](../architecture.md)). Versione fissata nel `package-lock.json`, aggiornata consapevolmente (Three.js ha rilasci mensili con breaking change documentati nella Migration Guide).
2. **Guscio del sito: Astro**, output **statico**. Il motore vive in `src/engine/` e **non importa nulla** da Astro, dai contenuti o dall'applicazione: la regola è verificata in CI con `no-restricted-imports` di ESLint. Se un giorno Astro non fosse più adatto, il motore si sposta senza modifiche.
3. **Tooling** come sopra.
4. **Pipeline dati in Python** (competenza esistente), **ottimizzazione asset in Node** (lo strumento di riferimento esiste solo lì).

Perché: è la combinazione che massimizza la comprensibilità del codice per chi lo studia (Three.js imperativo = si vede cosa succede alla GPU), le prestazioni su mobile, e la qualità delle pagine accessibili/multilingua, con il minor numero di concetti nuovi da imparare contemporaneamente.

## Conseguenze

- **Positive**: motore portabile e testabile in isolamento; pagine non-3D gratuite in termini di prestazioni; contenuti validati già in build; un solo linguaggio per frontend e asset tooling (TS), Python per i dati.
- **Negative / costi accettati**: dobbiamo costruire noi le parti che un motore completo darebbe (gestione asset, input, streaming delle zone); Astro è una dipendenza "grande" (mitigata dal confinamento: tocca solo il guscio).
- **Segnali per rivedere la decisione**: UI dell'applicazione 3D che diventa molto ricca e reattiva (valutare un micro-framework UI solo per l'overlay); necessità di fisica/XR (valutare Babylon.js); Astro che introduce vincoli sul modello statico.

## Domande aperte (risolte al checkpoint del 2026-12-04)

1. **Licenza del codice** → **EUPL-1.2** (licenza open source dell'Unione europea, copyleft, compatibile con GPL/LGPL/MPL; adatta al riuso nella PA ex art. 69 CAD). Testo in [`LICENSE`](../../LICENSE).
2. **Licenza dei contenuti originali** (testi, foto, modelli 3D realizzati per il progetto) → **CC BY 4.0**, salvo diversa esigenza futura del Comune. I dati derivati da OpenStreetMap restano sotto **ODbL 1.0** ([data-pipeline.md](../data-pipeline.md#licenze-e-attribuzioni)).
3. **Repository GitHub** → pubblico: <https://github.com/SalvoLombardo/palazzolo3d>.

## Nota all'accettazione: versioni verificate (2026-12-04)

Al momento dell'accettazione le versioni correnti erano più recenti di quelle citate nella ricerca. Scelte:

| Strumento | Versione | Motivo |
|---|---|---|
| Node.js | **26.14** (LTS attiva "Lithium", supporto fino ad aprile 2029) | Inizialmente fissata a 24.23; corretta lo stesso giorno: la 24 è in manutenzione dal 20-10-2026, mentre la 26 è la LTS attiva dal 28-10-2026 ed è quella dell’immagine Docker di Playwright usata per i test visivi. Fissata in `.nvmrc` e in `engines` |
| Astro | **7.x** (su Vite 8.4) | Ultima stabile; le scelte di questo ADR (output statico, content collections Zod, i18n) restano valide |
| TypeScript | **6.0.x**, non 7.x | TypeScript 7 (il compilatore nativo riscritto in Go) è uscito, ma `typescript-eslint` (≤ 6.0) e `@astrojs/check` (5–6) non lo supportano ancora. Si aggiornerà quando l'ecosistema lo permetterà. Verificato il 2026-12-04 con la PR di Dependabot #6 (`npm ci` fallisce per conflitto di peer con `@astrojs/check`): gli aggiornamenti major di TypeScript sono esclusi in `.github/dependabot.yml` e vanno rivalutati a mano a ogni milestone |
| ESLint | **10.x** | Richiesto da `eslint-plugin-astro` 3 |
| Vitest | **5.x** | Ultima stabile, compatibile con Vite 8 |
| Three.js | **r187** (`three@0.187`) | Ultima release al momento |
| Python | **3.14** | Previsto 3.13; scelta la 3.14 in M0.3: è stabile da oltre un anno, già installata sulla macchina di sviluppo e supportata da tutte le librerie geografiche previste (rasterio ha già le wheel per la 3.14). La 3.15 è uscita da troppo poco. Fissata in `pipeline/.python-version` |
