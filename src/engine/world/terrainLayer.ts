import { Mesh, type Object3D } from 'three';

import { instantiateModel, type ModelAsset } from '../assets/gltf.ts';
import type { GroundHeight } from './groundHeight.ts';

/**
 * Layer del terreno di una zona (M2.4.1; da M2.5.1 lo mette in scena il `ZoneManager`).
 *
 * I GLB li genera la pipeline (`palazzolo-pipeline build`, ADR-0010 e ADR-0011) già in
 * coordinate di scena: X = Est, Y = quota rispetto all'origine, Z = Sud (ADR-0003). Il
 * motore non sposta né ruota nulla: un terreno al posto sbagliato sarebbe un errore della
 * pipeline, e lo coglierebbero i suoi test. Normali e materiale (opaco, color terra) sono
 * dentro i file. La superficie va anche nella quota del suolo, che tiene la camera sopra i
 * pendii (M2.4.2).
 *
 * Qui non si scarica nulla: il caricamento (asincrono, annullabile) è del `ZoneManager`, che
 * chiama questa funzione solo quando il modello è arrivato e la zona serve ancora. Così la
 * parte specifica del terreno resta sincrona e non deve occuparsi di gare.
 */

/** Ciò che un layer lascia in scena: un oggetto da togliere e, al `dispose()`, da ripulire. */
export interface PlacedLayer {
  readonly object: Object3D;
  /** Toglie l'oggetto dalla scena e ritira ciò che il layer ha registrato. Idempotente. */
  dispose(): void;
}

/**
 * Mette in scena il terreno di un modello già caricato. Si crea una copia con nodi propri:
 * geometria e materiale restano della cache (AssetManager), che li libererà quando nessuno
 * li userà più. Chi chiama resta il proprietario dell'handle del modello.
 */
export function placeTerrain(
  asset: ModelAsset,
  ground: GroundHeight,
  name = 'terrain',
): PlacedLayer {
  const instance = instantiateModel(asset);
  instance.name = name;
  const keys = registerGround(instance, ground);
  let disposed = false;
  return {
    object: instance,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      instance.removeFromParent();
      for (const key of keys) ground.remove(key);
    },
  };
}

/**
 * Dà alla quota del suolo i triangoli della superficie di ogni mesh; restituisce le chiavi
 * con cui toglierli. La pipeline mette prima la superficie e poi le gonne, e scrive nelle
 * `extras` del GLB (che GLTFLoader copia in `userData`) quanti sono i triangoli della
 * superficie: le gonne, verticali, restano fuori.
 */
function registerGround(instance: Object3D, ground: GroundHeight): Mesh[] {
  const keys: Mesh[] = [];
  instance.updateMatrixWorld(true);
  instance.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const mesh = child as Mesh;
    const { index } = mesh.geometry;
    if (index === null) return;
    // Coordinate di scena: il GLB è già nel sistema del mondo, ma si applica comunque la
    // matrice del nodo, così un'eventuale trasformazione non darebbe quote sbagliate.
    const positions = mesh.geometry.getAttribute('position').clone().applyMatrix4(mesh.matrixWorld);
    const extras = mesh.userData as { surfaceTriangles?: unknown };
    const triangleCount =
      typeof extras.surfaceTriangles === 'number' ? extras.surfaceTriangles : index.count / 3;
    ground.add(mesh, { positions: positions.array, indices: index.array, triangleCount });
    keys.push(mesh);
  });
  return keys;
}
