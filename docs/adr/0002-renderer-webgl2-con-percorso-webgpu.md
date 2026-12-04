# ADR-0002: Renderer WebGL2 nel prototipo, percorso verso WebGPU

- **Stato:** Accettato (2026-12-04)
- **Data:** 2026-12-04
- **Collegati:** [ADR-0001](0001-stack-tecnologico.md), [ricerca §3](../research/best-practices.md#3-webgl-o-webgpu)

## Contesto

Three.js offre due renderer:

- `WebGLRenderer`: maturo, enorme base di esempi, materiali personalizzabili in GLSL.
- `WebGPURenderer`: usa WebGPU quando disponibile e ricade automaticamente su WebGL2; i materiali personalizzati si scrivono in **TSL** (Three Shading Language, un linguaggio di nodi in JavaScript che genera sia WGSL sia GLSL).

WebGPU è attivo di default sui principali browser desktop e su iOS 26, ma su Android dipende da versione di sistema e GPU. I telefoni di fascia media sono la nostra priorità. La regressione visiva in CI richiede un rendering deterministico su rasterizzatore software (SwiftShader), percorso molto più collaudato con WebGL.

## Opzioni considerate

1. **`WebGLRenderer` ora, migrazione valutata più avanti.** Pro: stabilità, documentazione, test visivi affidabili, compatibilità massima. Contro: non sfrutta WebGPU dove c'è; la migrazione futura ha un costo.
2. **`WebGPURenderer` da subito (con fallback WebGL2).** Pro: pronto per il futuro, TSL unico per entrambi i backend. Contro: più problemi aperti (es. ombre), meno esempi per chi impara, due backend da testare di fatto, comportamento in CI meno prevedibile.

## Decisione

**Opzione 1**, con tre accorgimenti che rendono la migrazione una modifica *locale*:

1. la creazione del renderer è isolata in un'unica *factory* (`src/engine/rendering/createRenderer.ts`);
2. si usano i materiali standard di Three.js (`MeshStandardMaterial`, `MeshLambertMaterial`…) ed eventuali personalizzazioni passano da un modulo dedicato, evitando `onBeforeCompile`/GLSL sparsi;
3. nessun accesso diretto al contesto WebGL fuori dal modulo di rendering.

## Conseguenze

- I test visivi possono girare su SwiftShader in Docker con risultati stabili.
- **Rivalutazione in M7** (tappa prestazioni): misure su dispositivi reali con entrambi i renderer; se WebGPU porta benefici misurabili sul target mobile, nuovo ADR che sostituisce questo.
