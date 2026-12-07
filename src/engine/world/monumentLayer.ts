import { Group, Mesh, MeshStandardMaterial, type Object3D } from 'three';

import type { AssetHandle, AssetManager } from '../assets/AssetManager.ts';
import { instantiateModel, type ModelAsset } from '../assets/gltf.ts';

import { modelYaw } from '../geo/coordinates.ts';
import type { LocalRect } from '../procedural/churchBaroque.ts';
import {
  placeholderFootprint,
  placeholderGeometry,
  type PlaceholderParams,
} from '../procedural/placeholder.ts';
import type { GroundHeight } from './groundHeight.ts';
import type { PlacedLayer } from './terrainLayer.ts';

/**
 * Monumenti di una zona (M4.3, ADR-0018; M4.4, ADR-0019): il **segnaposto procedurale** e,
 * se esiste, il modello vero (`public/models/<assetId>.glb`), che lo sostituisce con lo
 * stesso ancoraggio e lo stesso azimut.
 *
 * Come si mette in scena un monumento (docs/glossary-3d.md#trasformazioni):
 *
 * 1. la geometria nasce nello spazio locale del segnaposto: facciata verso +Z (il davanti di
 *    un modello glTF), origine al centro della base della facciata;
 * 2. la **rotazione** attorno a Y la gira verso l'azimut della facciata (`modelYaw`);
 * 3. la **traslazione** la porta all'ancoraggio, alla quota del terreno in quel punto.
 *
 * Il terreno è in pendenza: sotto il fondo della chiesa può essere più basso che sotto la
 * facciata. Si cerca il punto più basso sotto l'impronta e si allunga la base fino a lì, più
 * un margine: è la **fondazione**, che evita una chiesa sospesa nel vuoto
 * (docs/glossary-3d.md#fondazione). Dove il terreno sale, l'edificio entra nel pendio, come
 * fanno le chiese vere.
 *
 * Per questo la zona mette in scena i monumenti **dopo** il terreno: la quota del suolo deve
 * già contenerlo. Geometria e materiale sono creati qui e appartengono al layer, che li
 * libera al `dispose()` (docs/glossary-3d.md#dispose).
 */

/** Un monumento come lo riceve il motore: dati già validati e in coordinate di scena. */
export interface WorldMonument {
  /** Identificativo (l'`assetId` dei contenuti): dà il nome all'oggetto, `monument-<id>`. */
  readonly id: string;
  /** Centro della base della facciata, (x, z) di scena: la quota la dà il terreno. */
  readonly anchor: readonly [x: number, z: number];
  /** Azimut verso cui guarda la facciata: gradi da nord, in senso orario. */
  readonly headingDeg: number;
  readonly placeholder: PlaceholderParams;
  /**
   * Indirizzo del modello GLB (M4.4), se esiste: lo decide chi usa il motore, dal manifest
   * dei modelli. Senza, il monumento è il segnaposto.
   */
  readonly modelUrl?: string | undefined;
}

/** Fondazione sotto il punto più basso del terreno: copre i triangoli della TIN fra i campioni. */
export const FOUNDATION_MARGIN_M = 0.5;
/** Passo della griglia di campioni del terreno sotto l'impronta. */
export const FOOTPRINT_SAMPLE_STEP_M = 2;
/**
 * Pietra calcarea dorata, come quella del barocco ibleo: più calda del colore degli edifici
 * estrusi (#d6cbb3), così il monumento si distingue anche da lontano. Ruvida, non lucida.
 */
export const MONUMENT_COLOR = '#e2c78f';
const MONUMENT_ROUGHNESS = 0.85;

/**
 * Da spazio locale a scena, sul piano: ruotare di `yaw` attorno a Y e poi traslare. È la
 * stessa operazione che Three.js fa con `rotation.y` e `position` (matrice di rotazione
 * attorno a Y: x' = x cos + z sin, z' = −x sin + z cos).
 */
export function localToScene(
  [x, z]: readonly [number, number],
  anchor: readonly [number, number],
  yaw: number,
): [x: number, z: number] {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return [anchor[0] + x * cos + z * sin, anchor[1] - x * sin + z * cos];
}

/**
 * La quota più bassa del terreno sotto l'impronta, campionata su una griglia (bordi compresi).
 * `undefined` se in nessun campione c'è terreno.
 */
export function lowestGroundUnder(
  ground: GroundHeight,
  footprint: LocalRect,
  anchor: readonly [number, number],
  yaw: number,
): number | undefined {
  const steps = (min: number, max: number): number[] => {
    const count = Math.max(1, Math.ceil((max - min) / FOOTPRINT_SAMPLE_STEP_M));
    return Array.from({ length: count + 1 }, (_, index) => min + ((max - min) * index) / count);
  };
  let lowest: number | undefined;
  for (const x of steps(footprint.minX, footprint.maxX)) {
    for (const z of steps(footprint.minZ, footprint.maxZ)) {
      const height = ground.heightAt(...localToScene([x, z], anchor, yaw));
      if (height !== undefined && (lowest === undefined || height < lowest)) lowest = height;
    }
  }
  return lowest;
}

/** Ciò che serve a un monumento: la quota del suolo e, per il modello, la cache dei GLB. */
export interface MonumentServices {
  readonly ground: GroundHeight;
  readonly assets: AssetManager<ModelAsset>;
  /** Chiede un nuovo frame: il modello arriva quando la scena è ferma. */
  readonly invalidate: () => void;
}

/**
 * Come è finito il caricamento del modello:
 *
 * - `none`: il monumento non ha un modello, resta il segnaposto;
 * - `model`: il modello ha preso il posto del segnaposto;
 * - `failed`: il modello non si è caricato, resta il segnaposto;
 * - `cancelled`: il monumento è uscito di scena prima che il modello arrivasse.
 */
export type MonumentOutcome =
  | { readonly status: 'none' | 'model' | 'cancelled' }
  | { readonly status: 'failed'; readonly error: unknown };

export interface PlacedMonument extends PlacedLayer {
  /** Si risolve quando il monumento ha il suo aspetto definitivo. Non rifiuta mai. */
  readonly settled: Promise<MonumentOutcome>;
}

/** Nomi dei figli del nodo di un monumento: dicono che cosa mostra (sonda dei test, debug). */
const PLACEHOLDER_NAME = 'placeholder';
const MODEL_NAME = 'model';
const MONUMENT_PREFIX = 'monument-';

/**
 * Mette in scena un monumento. Subito il segnaposto; se c'è un modello (`modelUrl`), lo
 * scarica e, quando arriva, lo mette al posto del segnaposto, che viene liberato
 * (architecture.md §8). Se il modello non si carica resta il segnaposto: un monumento
 * semplificato è meglio di un buco nella piazza.
 *
 * Il nodo del monumento porta la trasformazione (ancoraggio e azimut); segnaposto e modello
 * ne sono figli senza trasformazioni proprie: condividono lo stesso spazio locale (facciata
 * verso +Z, origine al centro della base della facciata, docs/asset-pipeline.md). Il modello
 * non ha bisogno della fondazione: la parte sotto il suolo la modella Blender.
 *
 * Se all'ancoraggio non c'è terreno (non dovrebbe accadere: `content:check` verifica che
 * l'ancoraggio sia dentro la zona) il monumento si posa a quota 0, quella dell'origine della
 * scena, invece di far fallire la zona.
 */
export function placeMonument(monument: WorldMonument, services: MonumentServices): PlacedMonument {
  const { ground, assets, invalidate } = services;
  const yaw = modelYaw(monument.headingDeg);
  const base = ground.heightAt(...monument.anchor) ?? 0;
  const footprint = placeholderFootprint(monument.placeholder);
  const lowest = lowestGroundUnder(ground, footprint, monument.anchor, yaw) ?? base;
  const foundation = Math.max(0, base - lowest) + FOUNDATION_MARGIN_M;

  const node = new Group();
  node.name = `${MONUMENT_PREFIX}${monument.id}`;
  node.position.set(monument.anchor[0], base, monument.anchor[1]);
  node.rotation.y = yaw;
  // Il monumento non si muove: la matrice si calcola una volta, invece che a ogni frame
  // (docs/glossary-3d.md#trasformazioni).
  node.matrixAutoUpdate = false;
  node.updateMatrix();

  const geometry = placeholderGeometry(monument.placeholder, { foundation });
  // Materiale PBR (docs/glossary-3d.md#materiali-pbr): senza texture, colore uniforme.
  const material = new MeshStandardMaterial({
    color: MONUMENT_COLOR,
    roughness: MONUMENT_ROUGHNESS,
  });
  const placeholder = new Mesh(geometry, material);
  placeholder.name = PLACEHOLDER_NAME;
  node.add(placeholder);

  let disposed = false;
  let placeholderFreed = false;
  let model: { readonly handle: AssetHandle<ModelAsset>; readonly instance: Object3D } | undefined;
  /** Il segnaposto appartiene al monumento: lo si libera una volta sola. */
  const freePlaceholder = (): void => {
    if (placeholderFreed) return;
    placeholderFreed = true;
    placeholder.removeFromParent();
    geometry.dispose();
    material.dispose();
  };

  const loadModel = async (url: string): Promise<MonumentOutcome> => {
    let handle: AssetHandle<ModelAsset>;
    try {
      handle = await assets.acquire(url);
    } catch (error) {
      return disposed ? { status: 'cancelled' } : { status: 'failed', error };
    }
    if (disposed) {
      // Uscito di scena mentre il file arrivava: lo si restituisce subito alla cache.
      handle.release();
      return { status: 'cancelled' };
    }
    // Una copia del modello: nodi propri, geometrie e texture della cache (AssetManager).
    const instance = instantiateModel(handle.asset);
    instance.name = MODEL_NAME;
    node.add(instance);
    model = { handle, instance };
    freePlaceholder();
    invalidate();
    return { status: 'model' };
  };

  return {
    object: node,
    settled:
      monument.modelUrl === undefined
        ? Promise.resolve({ status: 'none' })
        : loadModel(monument.modelUrl),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      node.removeFromParent();
      freePlaceholder();
      // Il modello no: geometrie e texture sono della cache, che le libera all'ultimo
      // `release()` (docs/glossary-3d.md#dispose).
      model?.instance.removeFromParent();
      model?.handle.release();
      model = undefined;
    },
  };
}

/** Che cosa mostra ogni monumento sotto `root`: per la sonda dei test e il debug. */
export function describeMonuments(
  root: Object3D,
): { readonly id: string; readonly showing: 'model' | 'placeholder' }[] {
  const monuments: { id: string; showing: 'model' | 'placeholder' }[] = [];
  root.traverse((object) => {
    if (!object.name.startsWith(MONUMENT_PREFIX)) return;
    monuments.push({
      id: object.name.slice(MONUMENT_PREFIX.length),
      showing: object.getObjectByName(MODEL_NAME) === undefined ? 'placeholder' : 'model',
    });
  });
  return monuments.sort((a, b) => a.id.localeCompare(b.id));
}
