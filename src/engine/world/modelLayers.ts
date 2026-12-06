import { Mesh, type Material } from 'three';

import { instantiateModel, type ModelAsset } from '../assets/gltf.ts';
import type { PlacedLayer } from './terrainLayer.ts';

/**
 * Layer di una zona fatti di modelli già pronti (M3.6): edifici, strade, in futuro arredi.
 *
 * I GLB arrivano dalla pipeline già in coordinate di scena (ADR-0003). Quelli quantizzati
 * (ADR-0014) hanno sul nodo una scala e una traslazione che riportano gli interi in metri:
 * per questo si mette in scena la **copia dell'intero modello**, nodi compresi, e mai la sola
 * geometria (docs/glossary-3d.md#quantizzazione).
 *
 * Il motore non sa che cosa sia un edificio o una strada: conosce solo il **trattamento**
 * che un layer richiede, deciso da chi lo usa (`app/`):
 *
 * - `solid`: un oggetto qualunque, disegnato così com'è (gli edifici);
 * - `draped`: una superficie posata su un'altra (le strade sul terreno). La pipeline la tiene
 *   già 0,2 m sopra (ADR-0015); qui si aggiunge il **polygon offset**, che sposta la
 *   profondità della superficie verso la camera, in proporzione all'inclinazione e alla
 *   precisione del depth buffer: una seconda difesa contro lo z-fighting alle distanze più
 *   grandi e sui pendii visti di taglio (docs/glossary-3d.md#depth-buffer-e-z-fighting).
 */

/** Il polygon offset delle superfici drappeggiate: verso la camera (valori negativi). */
export const DRAPED_POLYGON_OFFSET = { factor: -1, units: -4 } as const;

/** Mette in scena una copia del modello, senza toccarla. Chi chiama tiene l'handle. */
export function placeSolid(asset: ModelAsset, name: string): PlacedLayer {
  const instance = instantiateModel(asset);
  instance.name = name;
  let disposed = false;
  return {
    object: instance,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      instance.removeFromParent();
    },
  };
}

/**
 * Mette in scena una copia del modello con i materiali spostati verso la camera.
 *
 * Il materiale della cache è condiviso da tutte le copie e appartiene all'`AssetManager`:
 * non lo si modifica, se ne crea una copia che **appartiene a questo layer**, e che il layer
 * libera al `dispose()` (le geometrie restano della cache).
 */
export function placeDraped(asset: ModelAsset, name: string): PlacedLayer {
  const instance = instantiateModel(asset);
  instance.name = name;
  const owned: Material[] = [];
  instance.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const mesh = child as Mesh;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const copies = materials.map((material) => {
      const copy = material.clone();
      copy.polygonOffset = true;
      copy.polygonOffsetFactor = DRAPED_POLYGON_OFFSET.factor;
      copy.polygonOffsetUnits = DRAPED_POLYGON_OFFSET.units;
      owned.push(copy);
      return copy;
    });
    mesh.material = Array.isArray(mesh.material) ? copies : (copies[0] ?? mesh.material);
  });
  let disposed = false;
  return {
    object: instance,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      instance.removeFromParent();
      for (const material of owned) material.dispose();
    },
  };
}
