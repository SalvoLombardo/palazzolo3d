import type { BufferGeometry } from 'three';

import {
  addBox,
  addCylinderY,
  addDome,
  addPrismZ,
  addPyramid,
  SolidBuilder,
  type Vec2,
} from './solidBuilder.ts';

/**
 * Segnaposto procedurale di una chiesa barocca (M4.3, ADR-0018): una sagoma riconoscibile
 * costruita da pochi numeri, finché non esiste il modello vero del monumento
 * (docs/glossary-3d.md#generazione-procedurale).
 *
 * Lo **spazio locale** del segnaposto (docs/glossary-3d.md#trasformazioni):
 *
 * - l'origine è il centro della base della facciata, il punto di ancoraggio dei contenuti;
 * - la facciata guarda verso **+Z**, il "davanti" di un modello glTF (−Y in Blender,
 *   docs/asset-pipeline.md): il modello vero, quando arriverà, prenderà il posto del
 *   segnaposto senza rotazioni in più. La chiesa si allunga verso −Z. `modelYaw` la gira
 *   verso l'azimut della facciata;
 * - chi guarda la facciata da fuori sta verso +Z e guarda verso −Z: la sua **destra è +X**.
 *   Così un punto di interesse `[destra, su, avanti]` è già `[x, y, z]` locale, e il
 *   campanile `right` sta verso +X;
 * - y = 0 è il suolo all'ancoraggio. Sotto, una **fondazione** scende fino a `foundation`
 *   metri: su un terreno in pendenza nessun lato resta sospeso
 *   (docs/glossary-3d.md#fondazione).
 *
 * Le parti, tutte in una geometria (una draw call):
 *
 * - la **facciata**, a `orders` ordini sovrapposti, ognuno più stretto di quello sotto e
 *   chiuso da una cornice sporgente;
 * - il **timpano** triangolare in cima; con il campanile al centro (la "facciata-campanile"
 *   di San Sebastiano e San Paolo) al suo posto c'è la torre;
 * - la **navata**, con tetto a due falde, più stretta e più bassa della facciata: da
 *   davanti si vede la facciata, come nelle chiese vere;
 * - il **campanile**, al centro sopra la facciata o accanto a essa, con la cuspide;
 * - la **cupola** facoltativa, su un tamburo, verso il fondo della navata, con la lanterna.
 *
 * Le proporzioni sono costanti scelte per dare una sagoma plausibile, non misure di una
 * chiesa precisa. Si evitano facce sovrapposte sullo stesso piano e con lo stesso verso, che
 * darebbero z-fighting (docs/glossary-3d.md#depth-buffer-e-z-fighting): le cornici
 * finiscono un poco prima del retro della facciata, il fusto delle torri finisce dentro la
 * loro cornice, la torre centrale è arretrata.
 */

export interface BellTowerParams {
  /** Altezza della torre, cuspide compresa, dal suolo. */
  readonly height: number;
  /** `left`/`right` per chi guarda la facciata; `centre` sopra di essa. */
  readonly position: 'left' | 'right' | 'centre';
}

/** Le misure di `church-baroque` (schema dei contenuti `ChurchBaroqueSchema`), in metri. */
export interface ChurchBaroqueParams {
  readonly kind: 'church-baroque';
  /** Larghezza della facciata. */
  readonly width: number;
  /** Profondità, dalla facciata al fondo della navata. */
  readonly depth: number;
  /** Altezza della facciata alla sommità del timpano (o della torre centrale alla base). */
  readonly facadeHeight: number;
  /** Ordini sovrapposti della facciata: 1, 2 o 3. */
  readonly orders: number;
  readonly dome?: boolean | undefined;
  readonly bellTower?: BellTowerParams | undefined;
}

export interface PlaceholderOptions {
  /** Metri di fondazione sotto il suolo dell'ancoraggio (≥ 0). */
  readonly foundation: number;
}

/** Rettangolo nel piano (x, z) dello spazio locale. */
export interface LocalRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** Spessore della facciata (si riduce per le chiese poco profonde). */
const FACADE_THICKNESS = 2;
/** Cornice tra gli ordini: alta 0,6 m, sporge 0,2 m ai lati e 0,4 m davanti. */
const CORNICE = { height: 0.6, side: 0.2, front: 0.4, backInset: 0.1 } as const;
/** Ogni ordine è più stretto del 18 % rispetto al primo. */
const ORDER_NARROWING = 0.18;
/** Timpano: alto il 22 % della base, al massimo un quarto della facciata. */
const PEDIMENT = { ratio: 0.22, maxShare: 0.25 } as const;
/** Navata: larga l'85 % della facciata, muri al 60 % della sua altezza. */
const NAVE = { widthRatio: 0.85, wallShare: 0.6, roofPitch: 0.28, roofMaxShare: 0.3 } as const;
/** Torre al centro: larga il 60 % dell'ultimo ordine, arretrata di 0,3 m, cuspide 25 %. */
const CENTRE_TOWER = { widthRatio: 0.6, maxWidth: 9, setback: 0.3, spireShare: 0.25 } as const;
/** Torre accanto alla facciata: lato pari al 30 % della facciata, cuspide 20 %. */
const SIDE_TOWER = { widthRatio: 0.3, maxWidth: 9, spireShare: 0.2 } as const;
/** Cupola: raggio fino al 30 % della navata, centro al 70 % della sua lunghezza. */
const DOME = { widthRatio: 0.3, depthRatio: 0.25, position: 0.7, drumRise: 0.4 } as const;
const LANTERN = { radiusRatio: 0.18, base: 0.9, top: 1.4 } as const;
const ROUND_SEGMENTS = 24;
const DOME_RINGS = 6;

/** Le misure derivate, calcolate una volta: le usano la geometria e l'impronta. */
interface Layout {
  readonly width: number;
  readonly depth: number;
  readonly thickness: number;
  /** Quota della cornice più alta, dove inizia il timpano o la torre centrale. */
  readonly corniceTop: number;
  readonly orders: readonly {
    readonly bottom: number;
    readonly top: number;
    readonly width: number;
  }[];
  readonly naveWidth: number;
  readonly naveWall: number;
  readonly ridge: number;
  /** Lato della torre accanto alla facciata e da che parte sta (x > 0 è la destra). */
  readonly sideTower: { readonly size: number; readonly minX: number } | undefined;
}

/** Controlla i parametri: un numero assurdo è un errore di chi chiama, non un caso da gestire. */
function validate(params: ChurchBaroqueParams, options: PlaceholderOptions): void {
  const positive = { width: params.width, depth: params.depth, facadeHeight: params.facadeHeight };
  for (const [name, value] of Object.entries(positive)) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(
        `church-baroque: ${name} must be a positive number, got ${String(value)}`,
      );
    }
  }
  if (!Number.isInteger(params.orders) || params.orders < 1 || params.orders > 3) {
    throw new RangeError(`church-baroque: orders must be 1, 2 or 3, got ${String(params.orders)}`);
  }
  if (!Number.isFinite(options.foundation) || options.foundation < 0) {
    throw new RangeError(
      `church-baroque: foundation must be ≥ 0, got ${String(options.foundation)}`,
    );
  }
  const tower = params.bellTower;
  if (tower !== undefined && (!Number.isFinite(tower.height) || tower.height <= 0)) {
    throw new RangeError(`church-baroque: bell tower height must be positive`);
  }
  if (tower?.position === 'centre' && tower.height <= params.facadeHeight) {
    throw new RangeError(
      `church-baroque: a centre bell tower (${String(tower.height)} m) must be taller than the facade (${String(params.facadeHeight)} m)`,
    );
  }
}

function layoutOf(params: ChurchBaroqueParams, foundation: number): Layout {
  const { width, depth, facadeHeight, orders } = params;
  const thickness = Math.min(FACADE_THICKNESS, depth / 4);
  const centreTower = params.bellTower?.position === 'centre';

  // Larghezza del corpo di ogni ordine: con la cornice, il primo è largo esattamente `width`.
  const bodyWidth = (index: number): number =>
    (width - 2 * CORNICE.side) * (1 - ORDER_NARROWING * index);
  const lastCorniceWidth = bodyWidth(orders - 1) + 2 * CORNICE.side;
  const pediment = centreTower
    ? 0
    : Math.min(PEDIMENT.ratio * lastCorniceWidth, PEDIMENT.maxShare * facadeHeight);
  const corniceTop = facadeHeight - pediment;
  const orderList = Array.from({ length: orders }, (_, index) => ({
    bottom: index === 0 ? -foundation : (corniceTop * index) / orders,
    top: (corniceTop * (index + 1)) / orders,
    width: bodyWidth(index),
  }));

  const naveWidth = NAVE.widthRatio * width;
  const naveWall = NAVE.wallShare * facadeHeight;
  const ridge = naveWall + Math.min(NAVE.roofPitch * naveWidth, NAVE.roofMaxShare * facadeHeight);

  const tower = params.bellTower;
  let sideTower: Layout['sideTower'];
  if (tower !== undefined && tower.position !== 'centre') {
    const size = Math.min(SIDE_TOWER.widthRatio * width, SIDE_TOWER.maxWidth, depth);
    // Per chi guarda la facciata la destra è +X: la torre di destra sta oltre width/2.
    sideTower = { size, minX: tower.position === 'right' ? width / 2 : -width / 2 - size };
  }
  return {
    width,
    depth,
    thickness,
    corniceTop,
    orders: orderList,
    naveWidth,
    naveWall,
    ridge,
    sideTower,
  };
}

/**
 * L'impronta a terra nello spazio locale: il rettangolo che contiene facciata, navata e
 * campanile laterale. Serve a cercare il punto più basso del terreno sotto la chiesa, da cui
 * dipende la fondazione.
 */
export function churchBaroqueFootprint(params: ChurchBaroqueParams): LocalRect {
  validate(params, { foundation: 0 });
  const layout = layoutOf(params, 0);
  const side = layout.sideTower;
  return {
    minX: Math.min(-layout.width / 2, side?.minX ?? 0),
    maxX: Math.max(layout.width / 2, side === undefined ? 0 : side.minX + side.size),
    minZ: -layout.depth,
    maxZ: 0,
  };
}

/** La geometria del segnaposto. Chi la riceve ne è il proprietario (`dispose()`). */
export function churchBaroqueGeometry(
  params: ChurchBaroqueParams,
  options: PlaceholderOptions,
): BufferGeometry {
  validate(params, options);
  const { foundation } = options;
  const layout = layoutOf(params, foundation);
  const { thickness, orders, naveWidth, naveWall, ridge, depth } = layout;
  const builder = new SolidBuilder();

  // Facciata: il corpo di ogni ordine e la sua cornice, che sporge davanti e ai lati.
  for (const order of orders) {
    const half = order.width / 2;
    addBox(builder, [-half, order.bottom, -thickness], [half, order.top, 0]);
    const corniceHalf = half + CORNICE.side;
    addBox(
      builder,
      [-corniceHalf, order.top - CORNICE.height, -(thickness - CORNICE.backInset)],
      [corniceHalf, order.top, CORNICE.front],
    );
  }

  const tower = params.bellTower;
  const last = orders[orders.length - 1];
  if (last !== undefined && tower?.position !== 'centre') {
    // Timpano: un prisma triangolare largo quanto l'ultima cornice.
    const half = last.width / 2 + CORNICE.side;
    addPrismZ(
      builder,
      [
        [-half, layout.corniceTop],
        [half, layout.corniceTop],
        [0, params.facadeHeight],
      ],
      -(thickness - CORNICE.backInset),
      CORNICE.front,
    );
  }

  // Navata: una "casetta" estrusa dal retro della facciata al fondo.
  const naveHalf = naveWidth / 2;
  addPrismZ(
    builder,
    [
      [-naveHalf, -foundation],
      [naveHalf, -foundation],
      [naveHalf, naveWall],
      [0, ridge],
      [-naveHalf, naveWall],
    ],
    -depth,
    -thickness,
  );

  if (tower !== undefined && last !== undefined) {
    if (tower.position === 'centre') {
      // Sopra la facciata, arretrata; parte dai muri della navata, così dal fianco non
      // sembra appoggiata sul nulla. La parte bassa resta nascosta in facciata e navata.
      const size = Math.min(
        CENTRE_TOWER.widthRatio * last.width,
        CENTRE_TOWER.maxWidth,
        depth - CENTRE_TOWER.setback,
      );
      const bodyTop = tower.height - CENTRE_TOWER.spireShare * (tower.height - params.facadeHeight);
      const z0 = CENTRE_TOWER.setback;
      addTower(builder, [-size / 2, -(z0 + size)], size, naveWall, bodyTop, tower.height);
    } else if (layout.sideTower !== undefined) {
      const { size, minX } = layout.sideTower;
      const bodyTop = tower.height * (1 - SIDE_TOWER.spireShare);
      addTower(builder, [minX, -size], size, -foundation, bodyTop, tower.height);
    }
  }

  if (params.dome === true) addDomeOnNave(builder, layout);

  return builder.build();
}

/**
 * Una torre quadrata di lato `size` a partire dall'angolo `[x, z]` (il minore dei due): il fusto da `bottom` a
 * `bodyTop`, chiuso da una cornice, e la cuspide fino a `top`. Il fusto finisce dentro la
 * cornice, perché le due facce di sopra non stiano sullo stesso piano (z-fighting).
 */
function addTower(
  builder: SolidBuilder,
  [x, z]: Vec2,
  size: number,
  bottom: number,
  bodyTop: number,
  top: number,
): void {
  addBox(builder, [x, bottom, z], [x + size, bodyTop - CORNICE.height / 2, z + size]);
  const out = CORNICE.side;
  addBox(
    builder,
    [x - out, bodyTop - CORNICE.height, z - out],
    [x + size + out, bodyTop, z + size + out],
  );
  addPyramid(builder, [x, z], [x + size, z + size], bodyTop, top);
}

/** Tamburo, cupola e lanterna verso il fondo della navata (all'incrocio con il transetto). */
function addDomeOnNave(builder: SolidBuilder, layout: Layout): void {
  const { naveWidth, naveWall, ridge, depth, thickness } = layout;
  const length = depth - thickness;
  const radius = Math.min(DOME.widthRatio * naveWidth, DOME.depthRatio * length);
  const centre: Vec2 = [0, -(thickness + DOME.position * length)];
  const drumTop = ridge + DOME.drumRise * radius;
  addCylinderY(builder, centre, radius, naveWall, drumTop, ROUND_SEGMENTS);
  addDome(builder, [centre[0], drumTop, centre[1]], radius, ROUND_SEGMENTS, DOME_RINGS);
  addCylinderY(
    builder,
    centre,
    LANTERN.radiusRatio * radius,
    drumTop + LANTERN.base * radius,
    drumTop + LANTERN.top * radius,
    ROUND_SEGMENTS / 2,
  );
}
