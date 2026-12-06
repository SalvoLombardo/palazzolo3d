# Pipeline degli asset 3D

> Stato: **progetto** (implementazione in M1.6 e M4.4). Ricerca di riferimento: [best-practices §4](research/best-practices.md#4-pipeline-degli-asset-3d).

## Obiettivo

Permettere di realizzare i monumenti in Blender con calma, mentre si impara, e vederli comparire nel sito **senza toccare il codice**: fino ad allora il sito mostra un **segnaposto procedurale** delle giuste dimensioni nello stesso punto.

## Flusso

```mermaid
flowchart LR
  A["Blender<br/>assets-src/monuments/&lt;id&gt;.blend"] -->|"blender -b … -P blender/scripts/export_monument.py"| B["GLB grezzo<br/>assets-src/exports/&lt;id&gt;.glb"]
  B -->|"npm run assets:build"| C{"Validazione<br/>glTF-Validator<br/>+ budget"}
  C -->|ok| D["Ottimizzazione<br/>glTF Transform:<br/>dedup · weld · resize ·<br/>meshopt · KTX2"]
  C -->|errore| X["Report:<br/>cosa correggere in Blender"]
  D --> E["public/models/&lt;id&gt;.glb"]
  E --> F["asset-manifest.json<br/>(hash, peso, triangoli)"]
  F --> G["Il motore usa il GLB<br/>al posto del segnaposto"]
```

## Segnaposto

Ogni monumento citato nei contenuti ha un `assetId` e una `PlaceholderSpec` (vedi [architettura §8](architecture.md#8-segnaposto-e-sostituzione-con-modelli-glb)):

```json
"monument": {
  "assetId": "san-sebastiano",
  "anchor": { "lat": 37.0, "lon": 14.9 },
  "headingDeg": 0,
  "placeholder": {
    "kind": "church-baroque",
    "params": { "width": 20, "depth": 40, "facadeHeight": 25, "bellTower": true }
  }
}
```

- `kind` sceglie un generatore in `src/engine/procedural/` (es. `church-baroque`, `bell-tower`, `fountain`, `box`).
- I segnaposto sono low-poly, con un materiale riconoscibile ma coerente con lo stile, e **deterministici** (stessi parametri → stessa geometria, utile per i test visivi).
- Quando `public/models/san-sebastiano.glb` esiste, il manifest lo segnala e il motore carica il GLB.

## Convenzioni di modellazione in Blender

| Aspetto | Regola | Perché |
|---|---|---|
| **Unità** | Metri (Scene Properties → Units → Metric, Unit Scale 1.0) | glTF usa i metri; 1 unità di scena = 1 m |
| **Assi** | Lavorare normalmente in Blender (Z in alto); l'esportatore glTF converte in Y-up (opzione "+Y Up" attiva) | Three.js e glTF sono Y-up |
| **Orientamento** | La facciata principale guarda verso **−Y di Blender** (cioè verso l'osservatore nella vista frontale, tasto `1` del tastierino) | Convenzione unica: nel glTF esportato la facciata guarda verso **+Z**, il "davanti" della specifica; il motore ruota il modello con `modelYaw` e l'azimut dai contenuti. Il segnaposto procedurale usa lo stesso riferimento (ADR-0018) |
| **Origine** | Al centro della base della facciata principale, a quota del sagrato (punto di ancoraggio) | Coincide con `anchor` nei contenuti |
| **Trasformazioni** | Applicate prima dell'export (Ctrl+A → All Transforms) | Evita scale/rotazioni nascoste |
| **Normali** | Rivolte verso l'esterno; "Shade Auto Smooth" con angolo ~30° | Illuminazione corretta |
| **Geometria** | Niente facce interne non visibili, niente n-gon complessi sulle superfici curve; la parte sotto il suolo va limitata (1 m) | Triangoli sprecati |
| **Materiali** | Principled BSDF; nomi dalla libreria condivisa (sotto) | L'esportatore glTF li traduce in `MeshStandardMaterial` |
| **Texture** | Lato potenza di 2 (512, 1024, 2048); base color in sRGB, le altre (normal, ORM) in Non-Color | KTX2 e mipmap richiedono potenze di 2; spazio colore corretto |
| **UV** | Unwrap pulito, senza sovrapposizioni per le texture uniche; texture ripetibili (pietra, coppi) su UV scalate | Vedi glossario: [UV](glossary-3d.md#uv-mapping) |

## Nomi

- **File**: `kebab-case`, uguale all'`assetId` dei contenuti: `san-sebastiano.blend` → `san-sebastiano.glb`.
- **Oggetti** in Blender: `<parte>` in kebab-case, senza prefissi superflui: `facade`, `bell-tower`, `dome`, `stairs`, `portal`.
- **LOD**: suffisso `-lod0`, `-lod1`, `-lod2` sugli oggetti (`facade-lod1`); l'export crea un nodo per LOD.
- **Materiali** (libreria condivisa, `assets-src/materials/library.blend`):
  - `stone-limestone` (pietra calcarea iblea, chiara)
  - `stone-limestone-dark` (pietra con patina)
  - `plaster-warm` (intonaco)
  - `roof-coppi` (tegole in cotto)
  - `wood-door`, `iron-wrought`, `glass-window`
  
  Il motore può riconoscere questi nomi e sostituirli con istanze condivise (meno materiali = meno cambi di stato della GPU).

## Budget per asset

| Tipo | Triangoli LOD0 | Triangoli LOD1 | Texture max | Peso GLB max (ottimizzato) | Materiali |
|---|---|---|---|---|---|
| Monumento principale (chiesa) | 50 000 | 10 000 | 2048² (base color), 1024² (normal/ORM) | 3 MB | ≤ 8 |
| Edificio notevole | 15 000 | 3 000 | 1024² | 1 MB | ≤ 4 |
| Arredo urbano (istanziato) | 1 000 | 200 | atlante condiviso 1024² | 150 KB | 1 |
| Albero | 1 500 | 300 | atlante condiviso | 200 KB | 1–2 |

I budget sono verificati da `npm run assets:build` (fallisce se superati) e possono essere rivisti in [performance.md](performance.md) con un'annotazione motivata.

## Ottimizzazione automatica

Script `scripts/optimize-assets.ts` (API Node di glTF Transform). Passi:

1. `dedup`, `prune`: elimina dati duplicati o non usati.
2. `weld`: unisce i vertici coincidenti (meno vertici, normali più pulite).
3. `resize`: limita le texture al budget.
4. **KTX2**: ETC1S per `baseColorTexture` ed `emissiveTexture`; UASTC per `normalTexture`, `occlusionTexture`, `metallicRoughnessTexture`. Lo strumento è `ktx create` di KTX-Software, eseguito nell'immagine Docker `tools/ktx/Dockerfile` (versione fissata, pacchetto verificato con SHA-256): niente da installare sul Mac, stesso encoder in locale e in CI. Controllo visivo obbligatorio al primo export di ogni asset.
5. **meshopt**: compressione di geometria (`EXT_meshopt_compression`) e quantizzazione (`KHR_mesh_quantization`).
6. Validazione finale con **glTF-Validator** (zero errori ammessi) e misura di triangoli, materiali, dimensioni texture.
7. Scrittura in `public/models/` e aggiornamento di `asset-manifest.json`.

I decoder (meshopt, Basis Universal per KTX2) sono **serviti dal nostro dominio**, non da CDN di terzi: privacy e CSP. Il decoder meshopt è WebAssembly incluso nel JavaScript del motore; il `.wasm` di Basis e il suo worker sono copiati da Vite in `/_astro/` con l'hash nel nome (cache immutabile). Il worker è un file generato da `scripts/build-basis-worker.ts` e ha una CSP propria: motivazioni in [ADR-0008](adr/0008-caricamento-degli-asset.md).

### Modello di prova (M1.6)

`public/models/test-pillar.glb` (13 KB) è un pilastro di 3 × 5 × 3 m in conci di calcare, con texture procedurale. Serve a collaudare l'intera catena (meshopt, KTX2 ETC1S con mipmap, caricamento, memoria) con un file nostro e senza problemi di licenza. Si rigenera con `node scripts/build-test-model.ts` (richiede Docker); l'output è deterministico (stesso hash a ogni esecuzione). La texture è ripetibile e scalata in metri (2,5 m per ripetizione), con l'origine del modello alla base: le stesse convenzioni dei modelli veri.

## Script Blender proposti (`blender/scripts/`)

| Script | Cosa fa | Fase |
|---|---|---|
| `export_monument.py` | Export glTF con le impostazioni standard; controlla unità, trasformazioni applicate, nomi dei materiali, origine; eseguibile da terminale senza interfaccia (`blender -b file.blend -P …`) | M4.4 |
| `check_scene.py` | Solo verifiche (report di problemi) senza esportare | M4.4 |
| `facade_grid.py` | Genera una griglia di aperture (finestre, balconi, lesene) su una facciata da parametri: piani, interassi, tipo di cornice | M5 / su richiesta |
| `array_along_curve.py` | Distribuisce elementi ripetuti (balaustre, mensole, statue) lungo un percorso | Su richiesta |
| `bake_ao.py` | Precalcola l'occlusione ambientale in una texture per i monumenti | M5 |

Gli script sono codice del progetto: stesse regole di qualità (tipi dove possibile, commenti sul perché, test delle funzioni pure che non dipendono da `bpy`).

## Sorgenti degli asset e Git LFS

I file `.blend` e le texture originali sono grandi e binari. Proposta: **Git LFS** per `assets-src/**` (quota gratuita GitHub: 1 GB di storage e banda/mese; sufficiente per il prototipo). Alternativa: tenere i `.blend` fuori dal repository, versionando solo gli export. Da confermare quando arriverà il primo modello (M4).

## Asset di terze parti

Ammessi solo con licenza **CC0** o **CC BY** (con attribuzione registrata nel registro dei crediti). Fonte consigliata: Poly Haven (CC0) per texture di pietra e materiali. Ogni asset esterno va registrato in `assets-src/THIRD_PARTY.md` con URL, autore, licenza e data di download.
