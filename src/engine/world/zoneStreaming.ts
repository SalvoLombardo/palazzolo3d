import type { Vec3Tuple } from '../camera/cameraView.ts';

/**
 * Quali zone del mondo tenere in memoria (M2.5.1, ADR-0012): logica pura, senza Three.js
 * né caricamenti, così si verifica con un percorso simulato della camera.
 *
 * La regola è la distanza fra la camera e la **scatola** della zona (il suo AABB, il
 * parallelepipedo allineato agli assi che la contiene; vedi docs/glossary-3d.md#streaming-delle-zone):
 * - una zona entra quando la camera arriva a `loadRadius` metri o meno;
 * - esce solo quando la camera è oltre `unloadRadius`, che è più grande.
 *
 * La fascia fra i due raggi è l'**isteresi**, la stessa idea del termostato che accende a 19°
 * e spegne a 21°: chi si muove avanti e indietro sul confine non provoca un carica/scarica a
 * ogni frame, perché per cambiare stato bisogna attraversare tutta la fascia.
 */

/** Il parallelepipedo che contiene una zona, in coordinate di scena (metri). */
export interface ZoneBounds {
  readonly min: Vec3Tuple;
  readonly max: Vec3Tuple;
}

export interface StreamingRadii {
  /** Distanza (m) entro cui una zona viene caricata. */
  readonly loadRadius: number;
  /** Distanza (m) oltre cui una zona caricata viene scaricata: almeno `loadRadius`. */
  readonly unloadRadius: number;
}

/** Un punto della scena: basta la forma, così va bene anche `camera.position` di Three.js. */
export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Una zona da tenere o lasciare: `wanted` dice se ora serve. */
export interface ZoneChange {
  readonly zoneId: string;
  readonly wanted: boolean;
}

/** Nessun cambiamento: lo stesso array a ogni frame tranquillo, invece di uno nuovo ogni volta. */
const NO_CHANGES: readonly ZoneChange[] = Object.freeze([]);

/**
 * Distanza fra un punto e una scatola: 0 se il punto è dentro. Su ogni asse si misura di
 * quanto il punto sta fuori dall'intervallo [min, max] (0 se ci sta dentro), poi Pitagora.
 */
export function distanceToBox(point: Point3, bounds: ZoneBounds): number {
  const outside = (value: number, min: number, max: number): number =>
    Math.max(min - value, 0, value - max);
  return Math.hypot(
    outside(point.x, bounds.min[0], bounds.max[0]),
    outside(point.y, bounds.min[1], bounds.max[1]),
    outside(point.z, bounds.min[2], bounds.max[2]),
  );
}

export class ZoneStreamer {
  private readonly zones: readonly { readonly id: string; readonly bounds: ZoneBounds }[];
  private readonly radii: StreamingRadii;
  private readonly wantedIds = new Set<string>();

  constructor(
    zones: readonly { readonly id: string; readonly bounds: ZoneBounds }[],
    radii: StreamingRadii,
  ) {
    const { loadRadius, unloadRadius } = radii;
    // `!(… > 0)` e non `<= 0`: così anche NaN viene rifiutato.
    if (!(loadRadius > 0) || !(unloadRadius >= loadRadius)) {
      throw new Error(
        `Invalid streaming radii: load ${String(loadRadius)} m, unload ${String(unloadRadius)} m`,
      );
    }
    this.zones = zones;
    this.radii = radii;
  }

  /** Le zone che servono adesso. */
  get wanted(): ReadonlySet<string> {
    return this.wantedIds;
  }

  /** Aggiorna lo stato con la nuova posizione della camera; restituisce solo ciò che cambia. */
  update(point: Point3): readonly ZoneChange[] {
    let changes: ZoneChange[] | undefined;
    for (const zone of this.zones) {
      const distance = distanceToBox(point, zone.bounds);
      const wasWanted = this.wantedIds.has(zone.id);
      // Dentro la fascia d'isteresi la zona resta com'era.
      const wanted = wasWanted
        ? distance <= this.radii.unloadRadius
        : distance <= this.radii.loadRadius;
      if (wanted === wasWanted) continue;
      if (wanted) this.wantedIds.add(zone.id);
      else this.wantedIds.delete(zone.id);
      (changes ??= []).push({ zoneId: zone.id, wanted });
    }
    return changes ?? NO_CHANGES;
  }
}
