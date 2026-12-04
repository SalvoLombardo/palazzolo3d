# Ricerca: best practice per Palazzolo Acreide 3D

> Stato: prima stesura (dicembre 2026). Questo documento riassume la ricerca condotta prima di scrivere codice.
> Ogni sezione termina con **"Cosa ne ricaviamo"**: la ricaduta concreta sul progetto, che rimanda all'ADR o al documento in cui la scelta è formalizzata.
> Dove le fonti erano discordanti o non verificabili lo dico esplicitamente ("da verificare"): sono punti che verranno chiusi nella milestone indicata.

## Indice

1. [Architettura di applicazioni Three.js manutenibili](#1-architettura-di-applicazioni-threejs-manutenibili)
2. [Three.js vanilla vs alternative](#2-threejs-vanilla-vs-alternative)
3. [WebGL o WebGPU?](#3-webgl-o-webgpu)
4. [Pipeline degli asset 3D](#4-pipeline-degli-asset-3d)
5. [Prestazioni su mobile di fascia media](#5-prestazioni-su-mobile-di-fascia-media)
6. [Edifici da OpenStreetMap e terreno da DEM](#6-edifici-da-openstreetmap-e-terreno-da-dem)
7. [Accessibilità per la PA italiana](#7-accessibilità-per-la-pa-italiana)
8. [Internazionalizzazione](#8-internazionalizzazione)
9. [Privacy e GDPR](#9-privacy-e-gdpr)
10. [Licenze di dati e asset](#10-licenze-di-dati-e-asset)
11. [Hosting statico e header di sicurezza](#11-hosting-statico-e-header-di-sicurezza)
12. [Test, inclusa la regressione visiva di WebGL](#12-test-inclusa-la-regressione-visiva-di-webgl)
13. [Sicurezza della supply chain e della CI](#13-sicurezza-della-supply-chain-e-della-ci)
14. [Best practice emerse che non erano nella richiesta](#14-best-practice-emerse-che-non-erano-nella-richiesta)
15. [Fonti](#15-fonti)

---

## 1. Architettura di applicazioni Three.js manutenibili

**Cosa dicono le fonti**

- Three.js è una *libreria di rendering*, non un motore completo: fornisce scene graph, materiali, loader e renderer, ma non impone come strutturare l'applicazione. La struttura è responsabilità nostra. [F1, F2]
- Lo schema ricorrente nei progetti medio-piccoli è modulare: un oggetto radice (spesso chiamato `Experience` o `Engine`) che possiede `Renderer`, `Camera`, `Sizes` (resize), `Time` (render loop), `Resources` (caricamento/rilascio asset), `World` (contenuto della scena) e un bus di eventi. [F2]
- Nei progetti grandi con molti comportamenti interagenti si adotta un ECS (Entity-Component-System) che tiene lo *stato applicativo* separato dallo scene graph di Three.js e lo sincronizza in un passo di "render sync". Le fonti avvertono di non memorizzare oggetti Three.js dentro i componenti e di non ricavare relazioni leggendo lo scene graph. [F3, F4]
- Per progetti che non sono giochi un ECS completo è spesso sovradimensionato; il vantaggio chiave (separare lo stato dai visual) si ottiene anche con un'architettura a moduli e un modello dati esplicito. [F2, F3]
- **Gestione della memoria**: le risorse GPU (geometrie, materiali, texture, render target) **non** vengono liberate dal garbage collector di JavaScript. `scene.remove(mesh)` toglie l'oggetto dalla scena ma lascia geometria/materiale/texture in memoria GPU: bisogna chiamare `dispose()` esplicitamente, facendo attenzione alle risorse condivise (le si libera solo quando nessuno le usa più). Anche `InstancedMesh` ha buffer propri da rilasciare. [F5, F6]
- Con TypeScript + Vite serve `moduleResolution: "bundler"` per risolvere correttamente i sotto-percorsi di `three/addons/...`. [F2]

**Cosa ne ricaviamo**

- Architettura a moduli con un `Engine` radice e **sottosistemi** con ciclo di vita esplicito (`init → update(dt) → dispose`), senza ECS. Se in futuro serviranno molti comportamenti interattivi (es. personaggi, simulazioni), un ECS si può introdurre *dentro* il motore senza toccare i contenuti. → [architecture.md](../architecture.md)
- Separazione netta **motore / contenuti / applicazione**: il motore non conosce Palazzolo, riceve un *manifest* di dati validato. → [ADR-0004](../adr/0004-contenuti-data-driven-validati-da-schema.md)
- Un `AssetManager` unico con **reference counting** e `dispose` deterministico; test automatici che verificano che `renderer.info.memory` torni ai valori iniziali dopo lo scaricamento di una zona. → [performance.md](../performance.md), [testing.md](../testing.md)

## 2. Three.js vanilla vs alternative

Confronto tra le opzioni realistiche, pesato sui criteri richiesti.

| Criterio | Three.js + TypeScript | React Three Fiber (R3F) | Babylon.js | PlayCanvas / Needle |
|---|---|---|---|---|
| Natura | Libreria di rendering | Renderer React per Three.js | Motore completo | Motore + editor |
| Manutenibilità a lungo termine | Alta se ci diamo una struttura (la nostra) | Alta per team React | Alta, API stabile | Dipende dall'editor/ecosistema |
| Curva di apprendimento per un dev backend | Media: si impara la grafica 3D "vera", un concetto alla volta | Alta: React + hooks + modello di riconciliazione **più** Three.js sotto | Media: API ampia ma documentata | Bassa all'inizio, alta per uscire dagli schemi |
| Prestazioni su mobile | Ottime, controllo totale | Buone; overhead di React trascurabile se usato bene, ma facile sbagliare (re-render) [F9] | Ottime | Ottime |
| Peso del bundle | Contenuto, tree-shaking | Three.js + React (~+45 KB gz) | Maggiore (motore completo) | Variabile |
| Ecosistema / esempi | Il più ampio del web 3D | Ampio (pmndrs) | Ampio, supporto Microsoft | Più piccolo |
| Stato 2026 | Release mensili (r18x), WebGPURenderer maturo [F7] | v10 in alpha "WebGPU first" a fine 2026; v9 stabile [F8] | 9.x stabile [F10] | — |
| Accessibilità | Da costruire (DOM parallelo) | Esiste `@react-three/a11y` [F25] | Da costruire | Needle ha un AccessibilityManager [F26] |

Osservazioni:

- **R3F** conviene quando l'app è già React o quando la UI è molto ricca e reattiva. Qui la UI è soprattutto *contenuto* (schede, testi, pagine accessibili): non serve React per questo. Aggiungerebbe un secondo modello mentale (riconciliazione dichiarativa) proprio mentre l'autore impara il primo (scene graph imperativo). [F8, F9]
- **Babylon.js** è un'ottima alternativa: motore più "completo" (fisica, GUI, inspector). Ma la maggior parte del materiale didattico, degli esempi di cartografia 3D web e degli strumenti glTF (es. glTF Transform di Don McCurdy, contributore di Three.js) è centrata su Three.js; e non ci servono le funzioni in più. [F10, F11]
- **PlayCanvas/Needle** spostano il lavoro su un editor: in contrasto con "codice leggibile e revisionato" e con l'obiettivo didattico.

**Cosa ne ricaviamo** → Three.js "vanilla" in TypeScript strict. Decisione formalizzata in [ADR-0001](../adr/0001-stack-tecnologico.md).

### 2.1 Il "guscio" del sito: serve un framework web?

Non è stato chiesto esplicitamente, ma è emerso dalla ricerca su accessibilità, i18n e SEO: il prodotto non è *solo* una scena 3D. Servono pagine HTML statiche e indicizzabili per ogni luogo (l'**alternativa non-3D** richiesta dall'accessibilità), routing per lingua (`/it/`, `/en/`), pagine di crediti, privacy e dichiarazione di accessibilità.

Opzioni valutate:

- **Vite "puro" multi-pagina** + script di prerendering scritti da noi: nessuna dipendenza in più, ma reinventeremmo routing i18n, content collections, generazione di pagine da Markdown, sitemap.
- **Astro** (v6 stabile da marzo 2026, costruito su Vite): genera HTML statico, ha *content collections* con validazione **Zod** (esattamente il "contenuto guidato da dati validato da schema" richiesto), routing i18n integrato, zero JavaScript nelle pagine che non lo richiedono. La scena 3D resta codice TypeScript vanilla caricato solo nella pagina "Esplora". Il progetto Astro è entrato in Cloudflare a inizio 2026; il framework resta open source (MIT). [F12, F13]
- **Next.js / SvelteKit**: pensati per app con server o molto interattive; più complessi del necessario.

**Cosa ne ricaviamo** → Astro come guscio statico, motore 3D indipendente dal framework (nessun import da Astro dentro `src/engine/`, verificato dal lint). → [ADR-0001](../adr/0001-stack-tecnologico.md)

## 3. WebGL o WebGPU?

- WebGPU è supportato di default in Chrome/Edge, Firefox 141+ e Safari 26 (iOS/iPadOS 26 compresi). [F14, F15]
- Su **Android** il supporto dipende da versione del sistema (≥ 12) e produttore della GPU (Qualcomm/ARM); Chrome lavora a un sottoinsieme ridotto della specifica per l'hardware più vecchio. Non esistono stime affidabili della quota di dispositivi mobili con WebGPU funzionante. [F15]
- Il `WebGPURenderer` di Three.js è considerato pronto per la produzione da diverse fonti dal 2025-26 e ha un *fallback automatico* a WebGL2; richiede però di scrivere i materiali personalizzati in **TSL** (Three Shading Language) invece che in GLSL. Si segnalano ancora problemi di migrazione (es. ombre). [F7, F16, F17]
- La regressione visiva in CI è più semplice e documentata con WebGL su rasterizzatore software (SwiftShader). [F21, F22]

**Cosa ne ricaviamo** → per il prototipo `WebGLRenderer` (WebGL2), con la creazione del renderer isolata in un unico modulo e i materiali scritti con i nodi standard di Three.js (niente GLSL custom se non indispensabile), così che il passaggio a `WebGPURenderer` sia una modifica locale. Rivalutazione prevista in M7 con misure reali sui dispositivi. → [ADR-0002](../adr/0002-renderer-webgl2-con-percorso-webgpu.md)

## 4. Pipeline degli asset 3D

- **glTF 2.0 / GLB** è il formato standard per il web ("il JPEG del 3D"); Blender lo esporta nativamente. [F11, F18]
- **Compressione della geometria**: Draco (molto compatto, decodifica più lenta) o **meshopt** (`EXT_meshopt_compression`: decodifica velocissima, comprime anche animazioni e morph target, si combina bene con gzip/brotli del CDN). [F11, F18]
- **Texture**: PNG/JPEG occupano poco in rete ma vengono **decompresse in VRAM** (una 2048² RGBA = 16 MB, +33% con le mipmap). **KTX2/Basis Universal** resta compressa anche in GPU. Due codec: **ETC1S** (piccolo, adatto a base color/emissive) e **UASTC** (qualità più alta, consigliato per normal map e texture "dati" come ORM). La qualità va verificata visivamente: ETC1S mal tarato degrada molto. [F18, F19, F20]
- **glTF Transform** (CLI e API Node) è lo strumento di riferimento per ottimizzare: deduplicazione, `weld`, `simplify`, `resize`, compressione meshopt/Draco, KTX2 per slot di texture. [F11, F18]
- **Convenzioni**: glTF è *Y-up*, destrorso, unità in **metri**; Blender è *Z-up* e l'esportatore converte automaticamente. Applicare scala/rotazione prima dell'export; origine dell'oggetto in un punto significativo (per noi: il punto di ancoraggio georeferenziato). [F18]
- **Validazione**: Khronos glTF-Validator verifica la conformità del file; i budget (triangoli, dimensioni texture, numero di materiali) vanno controllati con script propri.

**Cosa ne ricaviamo** → GLB + meshopt + KTX2 (ETC1S per colore, UASTC per normal/ORM), pipeline automatizzata con glTF Transform e validazione in CI. Dettagli in [asset-pipeline.md](../asset-pipeline.md).

## 5. Prestazioni su mobile di fascia media

- **Draw call**: è spesso il collo di bottiglia su mobile (costo CPU del driver). Indicazioni ricorrenti: < 100 draw call su mobile, ~100k vertici visibili come ordine di grandezza "sicuro". Sono regole empiriche da verificare con `renderer.info` sui dispositivi reali. [F6, F23]
- **Ridurre le draw call**: `InstancedMesh` (stessa geometria e materiale ripetuti: lampioni, alberi, panchine), `BatchedMesh` (geometrie diverse con lo stesso materiale, con culling per istanza), *merge* statico delle geometrie (edifici da OSM per zona e per materiale). [F6, F23]
- **LOD**: utile per oggetti complessi visti da lontano (monumenti); poco utile per geometrie già leggere. Gli esperti del forum consigliano di misurare prima di introdurlo. [F24]
- **Caricamento**: partire con poco (scena "di atterraggio" leggera) e caricare il resto in modo progressivo; suddividere il mondo in **zone** caricate/scaricate in base alla posizione della camera, con isteresi per evitare carica-scarica continui.
- **Risoluzione**: limitare il `devicePixelRatio` (es. max 2, e scendere dinamicamente se l'FPS cala) è il singolo intervento più efficace sugli schermi ad alta densità dei telefoni.
- **Ombre**: le shadow map sono costose; su mobile conviene un'unica luce direzionale con shadow map piccola e area limitata, oppure ombre "baked" (precalcolate in texture) per gli edifici statici.

**Cosa ne ricaviamo** → budget numerici in [performance.md](../performance.md), *quality tier* (basso/medio/alto) scelti a runtime, zone con streaming, merge/instancing nella pipeline dati.

## 6. Edifici da OpenStreetMap e terreno da DEM

**Pipeline tipica** (confermata da progetti recenti open source e da un articolo ISPRS 2026): [F27, F28, F29]

1. Ottenere le impronte degli edifici (`building=*`) e le strade (`highway=*`) da OSM (Overpass API o estratti Geofabrik).
2. Proiettare tutto in un sistema metrico locale (UTM) — OSMnx, per esempio, sceglie automaticamente la zona UTM dal centroide. [F29]
3. Stimare l'altezza: tag `height`, altrimenti `building:levels` × altezza di piano (≈ 3–3,5 m per edifici storici), altrimenti un valore di default per tipo; **registrare la fonte dell'altezza** usata per ogni edificio (dato misurato vs stimato). [F27]
4. Estrudere i poligoni (LoD1: prismi; tetti semplici come miglioramento successivo), poggiandoli sul terreno: quota di base = minimo del DEM sotto l'impronta, con una "fondazione" che scende sotto terra per non lasciare edifici sospesi sui pendii.
5. Generare il terreno come **TIN adattivo** (triangolazione più fitta dove il terreno varia, es. algoritmo Delatin/Martini) invece di una griglia regolare. [F27]
6. "Drappeggiare" strade e superfici sul terreno; esportare in glTF/GLB con un manifest.

**Riproducibilità**: Overpass supporta query *storiche* con `[date:"…"]`, quindi una query con data fissa restituisce sempre gli stessi dati. [F30]

**DEM disponibili per Palazzolo Acreide**

| Dataset | Risoluzione | Licenza | Note |
|---|---|---|---|
| **TINITALY 1.1** (INGV) | 10 m | **CC BY 4.0** (citazione: Tarquini et al., 2023, DOI 10.13127/tinitaly/1.1) | Proiezione UTM WGS84 fuso 32 (Palazzolo è nel fuso 33: va riproiettato). Materiale del 2014 parlava di uso non-profit: vale per la v1.0; la 1.1 è CC BY 4.0. [F31, F32] |
| **DTM SITR Regione Siciliana** (volo ATA 2012-13) | 2 m | **Da verificare**: la sezione download del SITR dichiara CC BY 4.0 "salvo diversamente specificato", ma il metadato di questo dataset non riporta la licenza in modo esplicito (quello del volo 2007-08 sì). [F33, F34] | Accesso via WCS. Molto più dettagliato: ideale per le piazze. |
| **Copernicus DEM GLO-30** | 30 m | Licenza Copernicus WorldDEM-30, gratuita, mondiale; attribuzione obbligatoria "produced using Copernicus WorldDEM-30 © DLR e.V." [F35, F36] | DSM (include edifici e vegetazione): meno adatto in città. Utile come riserva. |

**Cosa ne ricaviamo** → pipeline Python (pyproj, rasterio, shapely, numpy, trimesh) con dati grezzi fuori dal repository e manifest con checksum; TINITALY 1.1 come base certa, DTM SITR 2 m come miglioramento appena verificata la licenza (azione in M2). Sistema di coordinate in [ADR-0003](../adr/0003-sistema-di-coordinate.md), pipeline in [data-pipeline.md](../data-pipeline.md).

## 7. Accessibilità per la PA italiana

**Quadro normativo**

- La Legge 4/2004 (legge Stanca) e le **Linee guida AgID sull'accessibilità degli strumenti informatici** si applicano alla PA e ai soggetti che erogano servizi per suo conto; i requisiti tecnici rimandano alla norma europea **EN 301 549**, che per il web incorpora **WCAG 2.1 livello AA**. [F37, F38]
- Obblighi pratici: pubblicare la **dichiarazione di accessibilità** (modello AgID, Allegato 1) con un **meccanismo di feedback**; autovalutazione (modello aggiornato da AgID nell'aprile 2025). [F38]
- **Evoluzione**: EN 301 549 v4.1.1 (pubblicata a settembre 2026) passa a **WCAG 2.2**; fino alla citazione in Gazzetta Ufficiale UE il riferimento legale resta la v3.2.1 (WCAG 2.1 AA). WCAG 2.2 è diventata norma ISO/IEC 40500:2025. L'European Accessibility Act è in vigore dal 28 giugno 2025. [F39, F40, F41]
- Le **Linee guida di design per i siti e i servizi digitali della PA** (AgID, art. 53 CAD) e i kit di Designers Italia (Bootstrap Italia, modello Comuni) sono il riferimento per l'interfaccia dei siti istituzionali. [F42]

**Accessibilità di una scena 3D**

- Il contenuto di un `<canvas>` non ha semantica: per le tecnologie assistive è un'immagine muta. [F25, F43]
- Pratiche consigliate: etichetta descrittiva del canvas; **DOM parallelo** (nascosto visivamente ma presente nell'albero di accessibilità) che rispecchia gli oggetti interattivi con ruoli ed etichette; selezione da tastiera dei punti di interesse con focus visibile; annunci tramite *live region*; **evitare `role="application"`** che fa saltare il contenuto ai lettori di schermo; test con NVDA e VoiceOver e, se possibile, con persone con disabilità. [F25, F26, F43, F44]
- Nessuna soluzione "standard" esiste ancora per il 3D imperativo nel W3C: per questo la vera garanzia è una **alternativa equivalente non-3D** (pagine HTML con gli stessi contenuti). [F45]
- Movimento: rispettare `prefers-reduced-motion` (niente transizioni di camera animate, niente oscillazioni) e non introdurre lampeggiamenti.

**Cosa ne ricaviamo** → target **WCAG 2.1 AA** (obbligo attuale) con i criteri **WCAG 2.2 AA** adottati da subito dove non costano (sono pochi e utili: focus non oscurato, dimensione minima dei target, ecc.); pagine non-3D come canale primario e completo; viewer 3D come esperienza *aggiuntiva* resa il più accessibile possibile. → [accessibility.md](../accessibility.md)

## 8. Internazionalizzazione

- Per un sito statico la pratica consolidata è **un URL per lingua** (`/it/…`, `/en/…`) con `hreflang`, attributo `lang` corretto sull'`<html>` e selettore di lingua sempre visibile: migliora SEO e accessibilità (il lettore di schermo usa la pronuncia giusta). Astro offre routing i18n integrato. [F12]
- Separare **stringhe dell'interfaccia** (poche, gestite dagli sviluppatori) da **contenuti** (testi dei luoghi, gestiti da redattori/CMS).
- Usare le API `Intl` del browser per numeri, date e plurali invece di librerie.

**Cosa ne ricaviamo** → nessuna libreria i18n: dizionari TypeScript tipizzati per l'interfaccia (il compilatore segnala chiavi mancanti) e un file di contenuto per lingua per ogni luogo, con controllo in CI della completezza delle traduzioni. → [architecture.md](../architecture.md#internazionalizzazione)

## 9. Privacy e GDPR

- Le **Linee guida cookie del Garante** (provv. 10 giugno 2021) consentono senza consenso i cookie tecnici e gli analytics *assimilati ai tecnici* solo con misure che impediscano di identificare l'interessato (es. mascheramento dell'IP, niente incrocio dati). Lo scroll non vale come consenso. [F46]
- Strumenti senza cookie: Plausible (UE, anche self-hosted), Umami e GoatCounter (self-hosted, open source), Cloudflare Web Analytics (gratuito, non self-hostable). Anche senza cookie serve comunque una base giuridica e un'informativa. [F47]
- Rischi "nascosti" per un sito statico: font o librerie caricati da CDN di terzi (trasmettono l'IP dell'utente a terzi), video incorporati, mappe di terze parti.

**Cosa ne ricaviamo** → **nessun tracciamento nel prototipo**; tutto (font compresi) servito dal nostro dominio; informativa privacy essenziale in M8. Per il prodotto: eventuale analytics cookieless self-hosted in UE, previa valutazione con il Comune (titolare del trattamento). → [security.md](../security.md#privacy-by-design)

## 10. Licenze di dati e asset

- **OpenStreetMap — ODbL 1.0**: richiede un'attribuzione "ragionevolmente idonea" a far sapere a chi *vede o interagisce* con l'opera che i dati provengono da OSM, vicino all'opera e senza bisogno di interazione per vederla. Testo richiesto: "© OpenStreetMap contributors". [F48, F49, F50]
- Un'immagine o un rendering derivato da OSM è un *Produced Work* (licenziabile liberamente, con attribuzione). Se invece si estraggono/ricostruiscono quantità sostanziali di dati (come le nostre geometrie degli edifici), il risultato potrebbe essere un *Derivative Database*, soggetto a **share-alike** ODbL. La questione per i modelli 3D esportati non è risolta ufficialmente. [F49, F51]
- **TINITALY 1.1**: CC BY 4.0 con citazione obbligatoria. [F31]
- **Copernicus GLO-30**: gratuito, attribuzione obbligatoria, clausola di manleva verso il licenziante. [F35]
- **Asset di terze parti** (texture, modelli d'arredo): accettare solo **CC0** o **CC BY** (es. Poly Haven è CC0); evitare licenze "editorial only", NC (non commerciali) o ND.
- **Font**: Titillium Web (font del design system della PA) è sotto SIL Open Font License, auto-ospitabile.

**Cosa ne ricaviamo** → approccio prudente: trattiamo le geometrie derivate da OSM come *Derivative Database* e le pubblichiamo **sotto ODbL** (i GeoJSON intermedi nel repository), così siamo conformi in entrambe le interpretazioni; attribuzione OSM sempre visibile nel viewer; registro delle attribuzioni in `docs/data-pipeline.md` e pagina crediti generata dai dati. → [data-pipeline.md](../data-pipeline.md#licenze-e-attribuzioni)

## 11. Hosting statico e header di sicurezza

- **GitHub Pages** non permette di impostare header HTTP personalizzati: niente CSP via header, niente `frame-ancestors`, niente `Permissions-Policy`. Una CSP in `<meta>` copre solo una parte delle direttive. (Limite noto della piattaforma.)
- **Cloudflare**: Pages e Workers (static assets) supportano un file `_headers` per aggiungere header alle risposte statiche; Cloudflare indirizza i nuovi progetti verso Workers static assets. Piano gratuito adeguato. [F52, F53]
- **Netlify** offre funzioni equivalenti (`_headers`), con limiti di banda più stretti sul piano gratuito.
- **AWS** (S3 + CloudFront + Response Headers Policy, oppure Amplify Hosting) è il percorso naturale per un'infrastruttura più strutturata, coerente con le competenze dell'autore.

**Cosa ne ricaviamo** → hosting proposto: Cloudflare (piano gratuito), con build indipendente dal provider (cartella `dist/` statica + file `_headers`) e percorso di migrazione ad AWS documentato. **Richiede la tua approvazione** (account di un servizio esterno). → [ADR-0005](../adr/0005-hosting-statico-e-cdn.md)

## 12. Test, inclusa la regressione visiva di WebGL

- **Vitest 4** (stabile, integrato con Vite 8) per i test unitari; la *browser mode* è stabile. [F54]
- **Playwright** con `toHaveScreenshot()` per la regressione visiva. Il rendering dipende da sistema operativo, versione del browser, GPU e modalità headless: le immagini di riferimento vanno generate e confrontate **nello stesso ambiente**, tipicamente l'immagine Docker ufficiale di Playwright. [F21, F22, F55]
- Per WebGL in CI si forza il rasterizzatore software (**SwiftShader** via ANGLE) sia in locale sia in CI, così l'output è identico. I flag esatti di Chromium vanno verificati sulla versione in uso. [F21, F56]
- Rendere la scena **deterministica** per i test: tempo congelato, nessuna animazione, seed fisso per il procedurale, `devicePixelRatio` = 1, viewport fissa, e un segnale esplicito "scena pronta" (es. attributo `data-ready` sul canvas) prima dello scatto. Confronto con tolleranza minima e processo esplicito di aggiornamento delle immagini di riferimento. [F21, F22, F56]
- **Lighthouse CI** (azione `treosh/lighthouse-ci-action`) supporta budget e asserzioni su una build statica (`staticDistDir`); un'unica esecuzione è sufficiente per le verifiche statiche (punteggio accessibilità, peso), mentre le metriche temporali richiedono più esecuzioni per non essere instabili. [F57, F58]
- **axe-core** in Playwright per controlli automatici di accessibilità (coprono solo una parte dei criteri WCAG; il resto è verifica manuale).

**Cosa ne ricaviamo** → Vitest + Playwright (e2e, visivo, axe) + pytest + Lighthouse CI. → [ADR-0006](../adr/0006-strumenti-di-test.md), [testing.md](../testing.md)

## 13. Sicurezza della supply chain e della CI

- Fissare le GitHub Actions al **commit SHA completo** (non ai tag, che possono essere spostati: è successo con `trivy-action` a marzo 2026, 75 tag su 76 riscritti). GitHub permette di *imporre* il pinning via policy. [F59, F60]
- Lo SHA non basta da solo: le azioni annidate non sono fissate e uno SHA può puntare a un commit "impostore" proveniente da un fork. **zizmor** (Trail of Bits) analizza staticamente i workflow e rileva questi e altri problemi (permessi eccessivi, injection da input non fidati). [F59, F61]
- Dependabot (o Renovate) deve essere configurato anche per l'ecosistema `github-actions`, altrimenti gli SHA fissati non vengono mai aggiornati. [F59]
- Lockfile sempre committati; `npm ci` in CI; `npm audit` e `pip-audit`; permessi minimi del `GITHUB_TOKEN` (`permissions: contents: read` di default).

**Cosa ne ricaviamo** → regole in [security.md](../security.md#supply-chain).

## 14. Best practice emerse che non erano nella richiesta

1. **Pagine HTML statiche per ogni luogo** (SEO + accessibilità + condivisione social con anteprima): da qui la scelta di Astro.
2. **Contenuti tradotti con fallback esplicito**: una traduzione mancante deve far fallire la CI, non mostrare silenziosamente l'italiano.
3. **Origine locale delle coordinate**: le coordinate UTM (≈ 500 000, 4 100 000 m) in `float32` perdono precisione (tremolio dei vertici, *jitter*). Si lavora sempre in un sistema locale centrato vicino all'area. → [ADR-0003](../adr/0003-sistema-di-coordinate.md)
4. **Asset manifest generato in build**: il motore sa *prima* di chiedere un file se un modello GLB esiste; nessun 404 a runtime per scoprire se usare il segnaposto.
5. **Quality tier adattivo** basato sui frame misurati, non sul riconoscimento del modello di telefono (fragile).
6. **Budget come test**: pesi e numeri di draw call verificati automaticamente in CI, non solo dichiarati.
7. **Test di "dispose"**: dopo il carica/scarica di una zona la memoria GPU deve tornare al valore iniziale.
8. **Font del design system PA** (Titillium Web) auto-ospitato: coerenza istituzionale e nessuna chiamata a terzi.
9. **Riuso del software nella PA**: il Codice dell'Amministrazione Digitale (artt. 68-69) e le Linee guida AgID su acquisizione e riuso spingono verso il rilascio open source del software sviluppato per la PA (catalogo Developers Italia). La licenza del progetto va decisa presto (domanda aperta per te, vedi [ADR-0001](../adr/0001-stack-tecnologico.md#domande-aperte)).
10. **Dichiarazione di accessibilità e meccanismo di feedback** pronti per la demo, così lo studio e il Comune vedono che l'aspetto normativo è già considerato.

---

## 15. Fonti

Le fonti sono state consultate a dicembre 2026. Diverse fonti su versioni e date erano discordanti: in questi casi il documento lo segnala e la verifica è pianificata nella roadmap.

**Architettura Three.js e prestazioni**

- [F1] Three.js — documentazione e manuale: <https://threejs.org/manual/>
- [F2] Esempi di architettura modulare Three.js + Vite/TS (Experience/World/Resources), runoob: <https://www.runoob.com/threejs/threejs-project-architecture.html>; Three.js architecture: MVC, dev.to: <https://dev.to/i_babkov/threejs-architecture-mvc-f9c>
- [F3] Three.js architecture: ECS, dev.to: <https://dev.to/i_babkov/threejs-architecture-ecs-3fg2>; Integrating an ECS with three.js: <https://piratejl.github.io/archetype-ecs-lib/Explanation/integrating-an-ecs-with-three.js>
- [F4] Meta IWSDK — interop ECS/Three: <https://developers.meta.com/horizon/documentation/iwsdk/concepts/three-basics/interop-ecs-three/>
- [F5] Three.js manual — How to dispose of objects: <https://threejs.org/manual/#en/how-to-dispose-of-objects>
- [F6] Cutting WebGL draw calls with InstancedMesh and explicit geometry disposal (forum Three.js): <https://discourse.threejs.org/t/cutting-webgl-draw-calls-with-instancedmesh-and-explicit-geometry-disposal/97954>; BatchedMesh docs: <https://threejs.org/docs/pages/BatchedMesh.html>
- [F7] What's New in Three.js (2026), Utsubo: <https://www.utsubo.com/blog/threejs-2026-what-changed>; Releases mrdoob/three.js: <https://github.com/mrdoob/three.js/releases>; Migration Guide: <https://github.com/mrdoob/three.js/wiki/Migration-Guide>
- [F23] 100 Three.js Tips That Actually Improve Performance (2026): <https://www.utsubo.com/blog/threejs-best-practices-100-tips>; Best way to reduce draw calls (forum): <https://discourse.threejs.org/t/best-way-to-reduce-draw-calls/25186>
- [F24] When is it actually beneficial to use LOD in Three.js? (forum): <https://discourse.threejs.org/t/when-is-it-actually-beneficial-to-use-lod-in-three-js-for-performance/87697>

**Alternative a Three.js**

- [F8] Release R3F 10.0.0-alpha: <https://newreleases.io/project/npm/@react-three/fiber/release/10.0.0-alpha.6>; React Three Fiber vs Three.js (2026): <https://appscale.blog/en/blog/react-three-fiber-vs-threejs-declarative-vs-imperative-3d-2026>
- [F9] Why your React Three Fiber gallery drops to 5 FPS, dev.to: <https://dev.to/alanwest/why-your-react-three-fiber-gallery-drops-to-5-fps-and-how-to-fix-it-4661>
- [F10] Babylon.js (Wikipedia): <https://en.wikipedia.org/wiki/Babylon.js>; Three.js vs Babylon.js vs PlayCanvas (2026): <https://www.utsubo.com/blog/threejs-vs-babylonjs-vs-playcanvas-comparison>; Three.js vs R3F vs Babylon.js 2026: <https://www.pkgpulse.com/guides/threejs-vs-react-three-fiber-vs-babylonjs-3d-webgl-2026>
- [F12] Astro 6: <https://astro.build/blog/astro-6>; Upgrade to Astro v6: <https://docs.astro.build/en/guides/upgrade-to/v6/>
- [F13] Astro joins Cloudflare: <https://blog.cloudflare.com/astro-joins-cloudflare/>

**WebGPU**

- [F14] WebGPU is now supported in major browsers (web.dev): <https://web.dev/blog/webgpu-supported-major-browsers>
- [F15] WebGPU Implementation Status (gpuweb wiki): <https://github.com/gpuweb/gpuweb/wiki/Implementation-Status>; caniuse WebGPU: <https://caniuse.com/webgpu>
- [F16] WebGPU + Three.js Migration Guide (2026): <https://www.utsubo.com/blog/webgpu-threejs-migration-guide>
- [F17] Forum Three.js, tag webgpu-renderer: <https://discourse.threejs.org/tag/webgpu-renderer/1686>

**Asset pipeline**

- [F11] glTF Transform: <https://gltf-transform.dev/>; CLI su npm: <https://www.npmjs.com/package/@gltf-transform/cli>
- [F18] Khronos — KTX Artist Guide: <https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md>
- [F19] Don McCurdy — Choosing texture formats for WebGL and WebGPU applications: <https://www.donmccurdy.com/2024/02/11/web-texture-formats/>
- [F20] KTX texture resolution drop (forum): <https://discourse.threejs.org/t/ktx-texture-resolution-drop/44266>; Needle — compress textures: <https://engine.needle.tools/docs/how-to-guides/optimization/>

**Dati geografici**

- [F27] geoscena (PyPI): <https://pypi.org/project/geoscena/>
- [F28] ISPRS Annals XI-M-1-2026 (LoD1 da impronte + raster): <https://isprs-annals.copernicus.org/articles/XI-M-1-2026/71/2026/isprs-annals-XI-M-1-2026-71-2026.pdf>
- [F29] OSMnx (Boeing): <https://arxiv.org/pdf/1611.01890>
- [F30] Overpass QL — impostazione `date`: <https://wiki.openstreetmap.org/wiki/Overpass_API/Overpass_QL>
- [F31] TINITALY DEM (INGV): <https://tinitaly.pi.ingv.it/>; Download area 1.1: <https://tinitaly.pi.ingv.it/Download_Area1_1.html>; Disclaimer: <https://tinitaly.pi.ingv.it/disclaimer.html>
- [F32] EGU2014 — TINITALY (politica d'uso v1.0): <https://meetingorganizer.copernicus.org/EGU2014/EGU2014-8246.pdf>
- [F33] SITR Regione Siciliana — Licenza d'uso: <https://www.sitr.regione.sicilia.it/licenza-duso/>; Tematismi/download: <https://www.sitr.regione.sicilia.it/download/tematismi/>
- [F34] SITR — metadato MDT 2 m ATA 2012-2013 (export): <https://www.sitr.regione.sicilia.it/geoportale/it/Metadata/ExportXml/947>; relazioni MDT 2 m ATA 2007-2008: <https://www.sitr.regione.sicilia.it/geoportale/it/Metadata/Relations/502>
- [F35] Licenza Copernicus DEM 30: <https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf>
- [F36] Copernicus DEM (Data Space): <https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM>

**Accessibilità**

- [F37] AgID — Linee guida sull'accessibilità degli strumenti informatici (PDF): <https://www.agid.gov.it/sites/agid/files/2024-06/Linee%20Guida%20sull%27accessibilit%C3%A0%20degli%20strumenti%20informatici%20-%20PA.pdf>
- [F38] AgID — pagina Linee guida e allegati: <https://www.agid.gov.it/it/linee-guida>; Accessibilità: <https://www.agid.gov.it/it/accessibilita>
- [F39] NDA Ireland — EN 301 549 v4.1.1 published: <https://nda.ie/news/en301549-published>
- [F40] W3C — WCAG 2.2 approvata come ISO/IEC 40500:2025: <https://www.w3.org/WAI/news/2025-10-21/wcag22-iso>
- [F41] Commissione europea — accessibilità (Europa Web Guide): <https://commission.europa.eu/resources/europa-web-guide/design-content-and-development/accessibility/what-accessibility_it>
- [F42] AgID — Linee guida design siti web PA: <https://www.agid.gov.it/it/design-servizi/linee-guida-siti-web-pa>
- [F25] @react-three/a11y: <https://a11y.docs.pmnd.rs/introduction>
- [F26] Needle Engine — accessibility: <https://engine.needle.tools/docs/how-to-guides/accessibility>
- [F43] Accessibility for 3D websites (forum Three.js): <https://discourse.threejs.org/t/accessibility-for-3d-websites/87092>
- [F44] Figma — Building accessibility into a canvas-based product: <https://www.figma.com/blog/building-accessibility-into-a-canvas-based-product/>; model-viewer a11y issue: <https://github.com/google/model-viewer/issues/464>
- [F45] W3C APA — WebXR Standards and Accessibility Architecture Issues: <https://www.w3.org/WAI/APA/wiki/WebXR_Standards_and_Accessibility_Architecture_Issues>

**Privacy**

- [F46] Garante Privacy — Linee guida cookie e altri strumenti di tracciamento (10 giugno 2021, doc. 9677876): <https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9677876>
- [F47] PostHog — best GDPR-compliant analytics tools: <https://posthog.com/blog/best-gdpr-compliant-analytics-tools>; awesome-privacy-friendly-web-analytics: <https://github.com/spekulatius/awesome-privacy-friendly-web-analytics>

**Licenze OSM**

- [F48] OSMF — Attribution Guidelines: <https://osmfoundation.org/wiki/Attribution>
- [F49] OSMF — Licence and Legal FAQ: <https://osmfoundation.org/wiki/Licence_and_Legal_FAQ>
- [F50] OpenStreetMap — Copyright and License: <https://www.openstreetmap.org/copyright>
- [F51] OSM Community — plugin 3ds Max e attribuzione: <https://community.openstreetmap.org/t/a-3ds-max-plugin-that-builds-city-context-from-osm-is-our-attribution-done-right/147555>; Open Data License/Use Cases: <https://wiki.openstreetmap.org/wiki/Open_Data_License/Use_Cases>

**Hosting**

- [F52] Cloudflare Workers — static assets headers: <https://developers.cloudflare.com/workers/static-assets/headers/>; Pages headers: <https://developers.cloudflare.com/pages/configuration/headers/>
- [F53] Cloudflare — Migrate from Pages to Workers: <https://developers.cloudflare.com/workers/static-assets/migrate-from-pages/>; matrice di compatibilità: <https://developers.cloudflare.com/workers/static-assets/compatibility-matrix>

**Test**

- [F54] Vite 8 annuncio: <https://vite.dev/blog/announcing-vite8>; VoidZero, What's new (Mar 2026): <https://voidzero.dev/posts/whats-new-mar-2026>
- [F55] Playwright — Visual comparisons: <https://playwright.dev/docs/test-snapshots>
- [F21] End-to-end testing for web games (WebGL/WebGPU + Playwright): <https://barthpaleologue.github.io/Blog/posts/webgl-webgpu-playwright-setup>
- [F22] Determinism across environments (Playwright VR): <https://camoa.github.io/dev-guides/testing/visual-regression/playwright/pw-vr-determinism/>
- [F56] Argos — Playwright visual regression testing in CI: <https://argos-ci.com/blog/playwright-visual-regression-testing-ci>
- [F57] treosh/lighthouse-ci-action: <https://github.com/treosh/lighthouse-ci-action>
- [F58] web.dev — Performance monitoring with Lighthouse CI: <https://web.dev/articles/lighthouse-ci>

**Supply chain**

- [F59] Socket — Hardening GitHub Actions: <https://socket.dev/blog/hardening-github-actions-against-outside-threats>; Eclipse Foundation — Stop trusting mutable references: <https://blogs.eclipse.org/post/mika%C3%ABl-barbero/stop-trusting-mutable-references-how-eclipse-foundation-projects-should-harden>
- [F60] GitHub changelog — policy di blocco e SHA pinning delle Actions: <https://github.blog/changelog/2025-08-15-github-actions-policy-now-supports-blocking-and-sha-pinning-actions/>
- [F61] Packagist — Securing our GitHub Actions workflows with zizmor: <https://blog.packagist.com/securing-our-github-actions-workflows-with-zizmor/>
