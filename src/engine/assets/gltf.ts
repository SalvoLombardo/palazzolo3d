import { WebGLRenderer, type Group, type Object3D } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

import type { RendererLike } from '../rendering/RendererSubsystem.ts';
import type { AssetLoader } from './AssetManager.ts';
import { disposeObjectTree } from './disposeObject.ts';
// `?url`: Vite copia il file nella build con l'hash del contenuto nel nome e ne restituisce
// l'indirizzo (cache immutabile, stesso dominio). Il file è generato: scripts/build-basis-worker.ts.
import basisWorkerUrl from './generated/basis-worker.js?url';

/**
 * Un modello glTF caricato. `template` è l'originale condiviso dalla cache: non va aggiunto
 * alla scena direttamente, se ne crea una copia con `instantiateModel`.
 * Vedi docs/glossary-3d.md#gltf-e-glb.
 */
export interface ModelAsset {
  readonly url: string;
  readonly template: Group;
}

/**
 * Crea una copia del modello da mettere in scena. La copia ha nodi propri (posizione,
 * rotazione, genitore) ma **condivide** geometrie, materiali e texture con l'originale: dieci
 * copie dello stesso modello occupano la memoria GPU di una sola. Per questo le copie non si
 * liberano con `dispose()`: basta toglierle dalla scena e restituire l'handle all'`AssetManager`.
 */
export function instantiateModel(asset: ModelAsset): Object3D {
  return asset.template.clone(true);
}

/**
 * `KTX2Loader` che avvia i worker di decodifica da un file del nostro dominio invece che da un
 * URL `blob:` (ADR-0008, docs/security.md#header-http).
 *
 * Perché: il decoder Basis genera funzioni con `new Function(…)`. Un worker `blob:` eredita la
 * CSP della pagina, che quindi dovrebbe ammettere `'unsafe-eval'` ovunque; un worker caricato
 * da URL riceve invece la CSP della propria risposta, e il permesso resta confinato lì.
 *
 * Si sostituisce solo l'indirizzo da cui Three.js crea i worker (`workerSourceURL`, letto ogni
 * volta che ne serve uno nuovo); tutto il resto (protocollo dei messaggi, formati, pool) resta
 * quello di Three.js. Il contenuto del file coincide con ciò che Three.js metterebbe nel blob,
 * verificato da `scripts/lib/basis-worker.test.ts`; se un aggiornamento di Three.js cambiasse
 * il meccanismo, l'e2e del caricamento fallirebbe.
 */
class SameOriginKTX2Loader extends KTX2Loader {
  override async init(): Promise<void> {
    await super.init();
    if (this.workerSourceURL.startsWith('blob:')) URL.revokeObjectURL(this.workerSourceURL);
    this.workerSourceURL = new URL(basisWorkerUrl, document.baseURI).href;
  }
}

/**
 * Loader dei modelli GLB nel formato prodotto dalla nostra pipeline (docs/asset-pipeline.md):
 *
 * - **meshopt** (`EXT_meshopt_compression`): geometrie compresse, decompresse da un piccolo
 *   modulo WebAssembly incluso nel nostro JavaScript;
 * - **KTX2 / Basis Universal** (`KHR_texture_basisu`): texture che restano compresse anche
 *   nella memoria della GPU. Il file Basis è un formato "intermedio" che un decoder
 *   WebAssembly, in un Web Worker per non bloccare la pagina, converte nel formato compresso
 *   che la GPU di quel dispositivo capisce (ASTC sui telefoni recenti, BC7/S3TC sui PC, ETC2…).
 *   Per sapere quali formati sono supportati serve il renderer, da cui `detectSupport`.
 *
 * Vedi docs/glossary-3d.md#compressione-meshopt-e-ktx2 e ADR-0008.
 *
 * I file del decoder Basis (`basis_transcoder.wasm` e il worker) sono serviti dal nostro
 * dominio con l'hash nel nome: Vite li copia nella build (il `.wasm` riconoscendo il
 * `new URL(…, import.meta.url)` dentro `KTX2Loader`). Nessuna CDN di terzi.
 */
export function createGltfLoader(renderer: RendererLike): AssetLoader<ModelAsset> {
  // Controllo a runtime invece di un cast: il loader KTX2 interroga il WebGLRenderer vero
  // sulle estensioni della GPU. Nei test in Node si inietta un loader finto (EnginePlatform).
  if (!(renderer instanceof WebGLRenderer)) {
    throw new Error('createGltfLoader() requires a WebGLRenderer');
  }
  const ktx2Loader = new SameOriginKTX2Loader().detectSupport(renderer);
  const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2Loader);
  // Alla chiusura si terminano i Web Worker del decoder Basis.
  return gltfModelLoader(gltfLoader, () => {
    ktx2Loader.dispose();
  });
}

/** Ciò che serve di `GLTFLoader`: permette di verificare la logica in Node con un finto. */
export interface GltfSource {
  loadAsync(url: string): Promise<{ readonly scene: Group; readonly scenes: readonly Group[] }>;
}

/**
 * La logica del loader dei modelli, separata dal cablaggio con il browser (decoder, worker,
 * renderer): contratto "una scena per file", liberazione delle risorse, chiusura.
 */
export function gltfModelLoader(
  source: GltfSource,
  onDispose: () => void,
): AssetLoader<ModelAsset> {
  return {
    async load(url) {
      const gltf = await source.loadAsync(url);
      // Contratto degli asset: una sola scena per file. Con più scene, quelle non usate
      // resterebbero in memoria senza che nessuno le liberi.
      if (gltf.scenes.length !== 1) {
        for (const scene of gltf.scenes) disposeObjectTree(scene);
        throw new Error(`${url}: expected exactly one scene, found ${String(gltf.scenes.length)}`);
      }
      return { url, template: gltf.scene };
    },
    free(asset) {
      disposeObjectTree(asset.template);
    },
    dispose: onDispose,
  };
}
