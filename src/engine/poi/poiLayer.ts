import { Group, Vector3 } from 'three';

import type { Vec3Tuple } from '../camera/cameraView.ts';
import { modelYaw } from '../geo/coordinates.ts';
import type { GroundHeight } from '../world/groundHeight.ts';
import { localToScene } from '../world/monumentLayer.ts';
import type { PlacedLayer } from '../world/terrainLayer.ts';
import type { PoiMarkers } from './PoiMarkers.ts';

/**
 * I punti di interesse di una zona in scena (M4.5.1, ADR-0020).
 *
 * Un POI è dato rispetto a un **ancoraggio** sul terreno: per un dettaglio del monumento è
 * l'ancoraggio del monumento, con il suo azimut, e lo spostamento è nello spazio locale del
 * monumento (`[destra, su, avanti]` guardando la facciata, cioè X, Y, Z locali). Un punto sulla
 * mappa è un ancoraggio senza rotazione, con lo spostamento solo in altezza. La posizione in
 * scena si calcola come per il nodo del monumento: rotazione con `modelYaw`, traslazione
 * all'ancoraggio, quota del terreno in quel punto (docs/glossary-3d.md#trasformazioni). Così un
 * POI sulla cella campanaria resta sulla cella anche se si corregge l'azimut della chiesa.
 *
 * Per questo i POI vanno in scena con la zona, dopo il terreno, come i monumenti.
 */
export interface WorldPoi {
  /**
   * Identificativo unico in tutto il mondo: lo sceglie chi usa il motore (l'app usa
   * `<luogo>/<poi>`, perché due chiese possono avere entrambe una `bell-chamber`).
   */
  readonly id: string;
  /** Punto di riferimento sul terreno, (x, z) di scena. */
  readonly anchor: readonly [x: number, z: number];
  /** Azimut del riferimento, gradi da nord in senso orario (0 per un punto sulla mappa). */
  readonly headingDeg: number;
  /** Spostamento nel riferimento: `[destra, su, avanti]`, in metri. */
  readonly offset: Vec3Tuple;
}

/** Dove sta un POI in scena. Senza terreno all'ancoraggio, quota 0 come per i monumenti. */
export function poiPosition(poi: WorldPoi, ground: GroundHeight): Vector3 {
  const [right, up, forward] = poi.offset;
  const [x, z] = localToScene([right, forward], poi.anchor, modelYaw(poi.headingDeg));
  const base = ground.heightAt(...poi.anchor) ?? 0;
  return new Vector3(x, base + up, z);
}

/**
 * Crea i marcatori dei POI della zona. Il layer possiede solo i nodi: texture e materiali sono
 * del registro (`PoiMarkers`), condivisi da tutti i marcatori.
 */
export function placePois(
  pois: readonly WorldPoi[],
  markers: PoiMarkers,
  ground: GroundHeight,
): PlacedLayer {
  const group = new Group();
  group.name = 'pois';
  for (const poi of pois) group.add(markers.create(poi.id, poiPosition(poi, ground)));
  let disposed = false;
  return {
    object: group,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const poi of pois) markers.delete(poi.id);
      group.removeFromParent();
      group.clear();
    },
  };
}
