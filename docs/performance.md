# Prestazioni

> I budget sono **requisiti**, non auspici: dove possibile sono verificati automaticamente in CI (`budgets.json`). I valori iniziali derivano dalla ricerca ([best-practices §5](research/best-practices.md#5-prestazioni-su-mobile-di-fascia-media)) e saranno ricalibrati con le misure reali in M7: ogni modifica a un budget va motivata in questo file.

## Dispositivi di riferimento

| Classe | Esempi | Ruolo |
|---|---|---|
| **Mobile fascia media (target principale)** | Android di fascia media 2023-2025 (classe Samsung Galaxy A3x/A5x, Xiaomi Redmi Note), iPhone 12/13 | I budget sono tarati su questa classe |
| Mobile fascia bassa | Android economico 2021-2022 | Deve funzionare con il tier "basso" o offrire il fallback |
| Desktop/laptop | MacBook M2 (macchina di sviluppo), PC con grafica integrata | 60 FPS |
| Rete | 4G "lento" (≈ 9 Mbps giù, 150 ms RTT — profilo Lighthouse mobile) | Budget di caricamento |

## Budget di caricamento

| Voce | Budget | Misura |
|---|---|---|
| Pagine non-3D: JS totale | ≤ 30 KB (gzip) — idealmente 0 | Script di budget |
| Pagine non-3D: LCP (4G simulato) | ≤ 2,5 s | Lighthouse CI |
| Pagina Esplora: JS iniziale (guscio, senza il motore) | ≤ 30 KB gzip | Script di budget |
| Motore + Three.js (import dinamico) | ≤ 250 KB gzip | Script di budget |
| Prima scena utilizzabile (JS + zona iniziale) | ≤ 5 MB trasferiti | E2E con conteggio dei byte |
| Tempo alla prima scena utilizzabile (4G, mobile medio) | ≤ 8 s | Misura su dispositivo |
| Singola zona aggiuntiva | ≤ 3 MB | Script di budget sul manifest (`budgets.json` → `world.maxZoneMiB`, file veri in `dist/world/`, da M2.3.3) |
| Totale prototipo (tutte le zone) | ≤ 20 MB | Script di budget sul manifest (`world.maxTotalMiB`) |
| Monumento principale | ≤ 3 MiB, ≤ 16 draw call, ≤ 60 000 triangoli (LOD compresi) | `budgets.json` → `models`: `check:budgets` su ogni GLB di `dist/models/`, `assets:build` sugli export (anche materiali ≤ 8 e texture ≤ 2048 px colore, ≤ 1024 px dati), da M4.4. Motivazioni in [asset-pipeline.md](asset-pipeline.md#budget-per-asset) |

### Misure attuali (caricamento)

| Data | Versione | Voce | Misura | Budget |
|---|---|---|---|---|
| 2026-12-04 | M1.3 | Home: JS | 0 KiB | ≤ 30 KiB |
| 2026-12-04 | M1.3 | Esplora: JS iniziale (guscio) | 1,5 KiB gzip | ≤ 30 KiB |
| 2026-12-04 | M1.3 | Motore + Three.js (chunk `viewer`, import dinamico) | 130,1 KiB gzip | ≤ 250 KiB |
| 2026-12-04 | M1.4 | Motore + Three.js + `OrbitControls` e transizioni | 136,4 KiB gzip | ≤ 250 KiB |
| 2026-12-04 | M1.6 | Motore + `GLTFLoader`, `KTX2Loader`, decoder meshopt (WebAssembly incluso) | 190,4 KiB gzip | ≤ 250 KiB |
| 2026-12-04 | M1.6 | Worker del decoder Basis (`basis-worker.*.js`, ADR-0008) | 17,9 KiB gzip | ≤ 250 KiB |
| 2026-12-04 | M1.6 | `basis_transcoder.js` scaricato da `KTX2Loader` e non usato (costo accettato, ADR-0008) | 14,8 KiB gzip | — |
| 2026-12-04 | M1.6 | Modello di prova `test-pillar.glb` (geometria meshopt + texture KTX2 ETC1S 256 px con mipmap) | 13,3 KB | — |
| 2026-12-04 | M1.7 | Pannello di debug (`DebugPanel.*.js` + `debugPanel.*.css`, solo con `?debug`, ADR-0009) | 1,1 KiB + 0,3 KiB gzip | — |
| 2026-12-06 | M2.4.1 | Motore + layer del terreno, ambiente e manifest del mondo importato (chunk `viewer`) | 191,7 KiB gzip | ≤ 250 KiB |
| 2026-12-06 | M2.3 | Terreno delle tre zone (GLB non compressi: 8,0 + 15,4 + 8,5 KiB; 338 + 732 + 376 triangoli con le gonne) | 31,9 KiB | ≤ 3 MiB per zona, ≤ 20 MiB in tutto |
| 2026-12-06 | M3.3 | Edifici delle tre zone (GLB float32 non compressi; 2712 + 4548 + 1640 triangoli) | 655 KiB | ≤ 3 MiB per zona |
| 2026-12-06 | M3.4 | Edifici quantizzati al cm e compressi con meshopt (48,5 + 80,3 + 30,2 KiB, ADR-0014) | 159 KiB | ≤ 3 MiB per zona |
| 2026-12-06 | M3.4 | Mondo intero (terreno + edifici): per zona 56,5 / 95,6 / 38,6 KiB, 2 draw call, 3050 / 5280 / 2016 triangoli | 191 KiB | ≤ 10 draw call e ≤ 30 000 triangoli per zona |
| 2026-12-06 | M3.5 | Strade delle tre zone (colore per vertice, quantizzate, meshopt: 18,1 + 33,7 + 18,5 KiB; 991 + 1832 + 917 triangoli) | 70 KiB | 1 draw call per zona |
| 2026-12-06 | M3.6 | Frame alla vista d'insieme con le tre zone in scena (terreno, strade, edifici), misurato in E2E da `renderer.info` | 9 draw call, 14 086 triangoli | ≤ 100 draw call e ≤ 300 000 triangoli per frame |

Il decoder Basis vero e proprio (`basis_transcoder.*.wasm`, 515 KiB, circa 239 KiB con gzip) si scarica solo nella pagina Esplora, una volta (cache immutabile), e non rientra nei budget dei chunk JavaScript: lo script di budget misura i file `.js`. Con i modelli veri si valuterà un budget dedicato ai file WebAssembly.

L'avviso di Vite sui chunk oltre 500 KB *non compressi* è alzato a 800 KB (`astro.config.ts`): il motore lo supera per natura e il controllo che conta è il budget sul peso compresso.

## Budget di rendering (mobile di fascia media, tier "medio")

| Voce | Budget | Misura |
|---|---|---|
| FPS | ≥ 30 stabili (p95 del tempo di frame ≤ 33 ms); 60 su desktop | Su dispositivo (protocollo sotto) |
| Draw call per frame | ≤ 100 (tier medio), ≤ 60 (tier basso) | E2E alle inquadrature di riferimento (`renderer.info.render.calls`) |
| Triangoli visibili | ≤ 300 000 (medio), ≤ 150 000 (basso) | E2E (`renderer.info.render.triangles`) |
| Draw call di una zona (tutti i layer) | ≤ 10 | Script di budget sui GLB veri (`budgets.json` → `world.maxZoneDrawCalls`, da M3.4) |
| Triangoli di una zona (tutti i layer) | ≤ 30 000 | Script di budget sui GLB veri (`world.maxZoneTriangles`, da M3.4) |
| Memoria texture GPU stimata | ≤ 128 MB | Script (somma delle texture caricate, con mipmap) |
| Heap JS | ≤ 150 MB | DevTools su dispositivo |
| Pixel ratio massimo | 2 (alto), 1,5 (medio), 1 (basso) | Configurazione dei tier |
| Shadow map | 2048² (alto), 1024² (medio), nessuna/precalcolate (basso) | Configurazione dei tier |

### Quota di una zona nel budget di rendering

I budget per zona (M3.4) dividono il budget per frame tra le zone che possono essere in scena insieme. Con il raggio di caricamento di 1100 m (ADR-0012) e zone di 200-450 m, nel prodotto saranno caricate **fino a circa 6 zone**:

- 6 × 10 draw call = 60, sulle 100 del tier medio; le restanti 40 sono per monumenti, arredi e ambiente;
- 6 × 30 000 triangoli = 180 000, sui 300 000 del tier medio; i restanti 120 000 sono per i monumenti.

Oggi ogni zona ha 3 draw call (terreno, edifici e strade, un materiale ciascuno) e al massimo 7112 triangoli. Ogni monumento aggiunge una draw call: il segnaposto procedurale (M4.3) ha da 118 triangoli (San Sebastiano, San Paolo) a 540 (tre ordini, torre e cupola). I valori si ricalibreranno in M7 con le misure su dispositivo.

## Tier di qualità

Scelta iniziale in base a segnali semplici (dimensione dello schermo, `navigator.hardwareConcurrency`, estensioni WebGL disponibili), poi **adattamento a runtime**: se il tempo di frame medio supera la soglia per alcuni secondi si scende di un livello (prima il pixel ratio, poi le ombre, poi la distanza di vista); si risale con prudenza. L'utente può forzare il livello dalle impostazioni (preferenza salvata in `localStorage`). Niente riconoscimento del modello di telefono: fragile e invadente.

## Tecniche adottate

- Import dinamico del motore solo nella pagina Esplora.
- Rendering **on demand**: niente frame se nulla cambia (risparmio batteria, meno calore).
- Merge statico degli edifici per zona/materiale; `InstancedMesh` per elementi ripetuti; `BatchedMesh` se servono geometrie diverse con lo stesso materiale.
- Compressione meshopt e KTX2; asset con hash nel nome e cache `immutable`.
- Streaming per zone con isteresi; caricamento progressivo (terreno → edifici → monumento → arredi).
- LOD per i monumenti, solo se le misure lo giustificano.
- Materiali condivisi (pochi cambi di stato della GPU).
- Pausa del loop quando la scheda non è visibile.

## Come si misura

### In CI (deterministico)

- `npm run check:budgets`: pesi dei bundle e degli asset, draw call e triangoli dei GLB delle zone e dei modelli.
- `npm run assets:build` (in locale, all'arrivo di un modello): stessi limiti, più materiali e texture, sugli export di Blender.
- E2E: byte trasferiti per la prima scena, draw call e triangoli alle inquadrature di riferimento.
- Lighthouse CI: metriche delle pagine statiche e del guscio di Esplora.

<a id="protocollo-di-misura-su-dispositivo"></a>

### Su dispositivo

Le prestazioni reali di rendering non si possono misurare in CI (nessuna GPU). Protocollo a ogni milestone da M1:

1. Build di produzione sull'URL di anteprima.
2. Dispositivo carico (> 50%), non in risparmio energetico, temperatura ambiente, app in background chiuse.
3. Rete: Wi-Fi e 4G reale (annotare quale).
4. Aprire `/<lingua>/esplora/?debug&bench`: la modalità `bench` percorre automaticamente le inquadrature di riferimento per 60 s e registra tempo di frame (media, p95, p99), draw call, triangoli, memoria.
5. Ripetere 3 volte; riportare la mediana nel devlog e in tabella qui sotto.
6. Debug remoto: Chrome DevTools via USB per Android, Safari Web Inspector per iOS.

### Risultati

| Data | Versione | Dispositivo | Tier | FPS medio | p95 frame (ms) | Draw call | Triangoli | Prima scena (s) |
|---|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | — | — |

*(da compilare da M1)*
