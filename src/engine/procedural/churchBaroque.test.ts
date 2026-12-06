import { describe, expect, it } from 'vitest';

import {
  churchBaroqueFootprint,
  churchBaroqueGeometry,
  type ChurchBaroqueParams,
} from './churchBaroque.ts';
import { placeholderFootprint, placeholderGeometry } from './placeholder.ts';

/** Una chiesa di 20 × 40 m, facciata alta 24 m a due ordini: né torre né cupola. */
const PLAIN: ChurchBaroqueParams = {
  kind: 'church-baroque',
  width: 20,
  depth: 40,
  facadeHeight: 24,
  orders: 2,
};
const NO_FOUNDATION = { foundation: 0 };

/** Riquadro della geometria come [min, max] di x, y, z. */
function boxOf(params: ChurchBaroqueParams, foundation = 0) {
  const geometry = churchBaroqueGeometry(params, { foundation });
  const box = geometry.boundingBox;
  if (box === null) throw new Error('No bounding box');
  return { min: box.min.toArray(), max: box.max.toArray(), geometry };
}

describe('churchBaroqueGeometry', () => {
  it('fits the measures: facade width, depth, facade height; the cornices project 0.4 m', () => {
    const { min, max } = boxOf(PLAIN);
    expect(min[0]).toBeCloseTo(-10);
    expect(max[0]).toBeCloseTo(10);
    expect(min[1]).toBeCloseTo(0);
    expect(max[1]).toBeCloseTo(24);
    // La facciata guarda verso +Z (il davanti di un modello glTF); la navata arriva fino alla
    // profondità, verso −Z.
    expect(min[2]).toBeCloseTo(-40);
    expect(max[2]).toBeCloseTo(0.4);
  });

  it('goes down by the foundation, and only there', () => {
    const { min, max } = boxOf(PLAIN, 3.5);
    expect(min[1]).toBeCloseTo(-3.5);
    expect(max[1]).toBeCloseTo(24);
  });

  it('is one non-indexed geometry, without groups: one draw call', () => {
    const { geometry } = boxOf({
      ...PLAIN,
      dome: true,
      bellTower: { height: 40, position: 'centre' },
    });
    expect(geometry.index).toBeNull();
    expect(geometry.groups).toEqual([]);
    expect(Object.keys(geometry.attributes).sort()).toEqual(['normal', 'position']);
  });

  it('is deterministic: the same parameters give the same vertices', () => {
    const params = { ...PLAIN, orders: 3, dome: true } as const;
    const first = churchBaroqueGeometry(params, { foundation: 2 });
    const second = churchBaroqueGeometry(params, { foundation: 2 });
    expect(first.getAttribute('position').array).toEqual(second.getAttribute('position').array);
    expect(first.getAttribute('normal').array).toEqual(second.getAttribute('normal').array);
  });

  it('puts a centre bell tower on top of the facade, within its width', () => {
    const { min, max } = boxOf({ ...PLAIN, bellTower: { height: 42, position: 'centre' } });
    expect(max[1]).toBeCloseTo(42);
    expect(min[0]).toBeCloseTo(-10);
    expect(max[0]).toBeCloseTo(10);
  });

  it('puts a side bell tower beside the facade: "right" for who looks at it is +X', () => {
    // Lato: il 30 % della facciata, 6 m; la cornice in cima alla torre sporge di 0,2 m.
    const right = boxOf({ ...PLAIN, bellTower: { height: 30, position: 'right' } });
    expect(right.min[0]).toBeCloseTo(-10);
    expect(right.max[0]).toBeCloseTo(16.2);
    expect(right.max[1]).toBeCloseTo(30);

    const left = boxOf({ ...PLAIN, bellTower: { height: 20, position: 'left' } }, 1);
    expect(left.min[0]).toBeCloseTo(-16.2);
    expect(left.max[0]).toBeCloseTo(10);
    // Più bassa della facciata: comanda il timpano. La torre scende con la fondazione.
    expect(left.max[1]).toBeCloseTo(24);
    expect(left.min[1]).toBeCloseTo(-1);
  });

  it('raises a dome with its lantern above the nave roof', () => {
    // Navata larga 17 m, muri a 14,4 m, colmo a 14,4 + 0,28 × 17 = 19,16 m. Raggio
    // min(0,3 × 17, 0,25 × 38) = 5,1 m; tamburo fino a 19,16 + 0,4 × 5,1; lanterna fino a
    // 1,4 raggi sopra il tamburo.
    const { min, max } = boxOf({ ...PLAIN, dome: true });
    expect(max[1]).toBeCloseTo(19.16 + 0.4 * 5.1 + 1.4 * 5.1);
    expect(min[2]).toBeCloseTo(-40);
  });

  it('makes the narrowest facades and shortest churches without degenerate parts', () => {
    const tiny = {
      kind: 'church-baroque',
      width: 4,
      depth: 4,
      facadeHeight: 4,
      orders: 3,
    } as const;
    const { min, max, geometry } = boxOf({
      ...tiny,
      dome: true,
      bellTower: { height: 6, position: 'centre' },
    });
    expect(min[0]).toBeCloseTo(-2);
    expect(max[0]).toBeCloseTo(2);
    expect(min[2]).toBeCloseTo(-4);
    expect(max[1]).toBeCloseTo(6);
    const positions = Array.from(geometry.getAttribute('position').array);
    expect(positions.every(Number.isFinite)).toBe(true);
  });

  it.each([
    [
      'a centre bell tower lower than the facade',
      { bellTower: { height: 20, position: 'centre' } },
    ],
    ['four orders', { orders: 4 }],
    ['a fractional number of orders', { orders: 1.5 }],
    ['a zero width', { width: 0 }],
    ['a non-finite depth', { depth: Number.NaN }],
    ['a negative bell tower', { bellTower: { height: -1, position: 'left' } }],
  ] as const)('rejects %s', (_name, change) => {
    expect(() => churchBaroqueGeometry({ ...PLAIN, ...change }, NO_FOUNDATION)).toThrow(RangeError);
  });

  it('rejects a negative foundation', () => {
    expect(() => churchBaroqueGeometry(PLAIN, { foundation: -1 })).toThrow(RangeError);
  });
});

describe('churchBaroqueFootprint', () => {
  it('is the ground rectangle: facade width (plus the side tower) by the depth', () => {
    expect(churchBaroqueFootprint(PLAIN)).toEqual({ minX: -10, maxX: 10, minZ: -40, maxZ: 0 });
    expect(
      churchBaroqueFootprint({ ...PLAIN, bellTower: { height: 30, position: 'right' } }),
    ).toEqual({ minX: -10, maxX: 16, minZ: -40, maxZ: 0 });
    expect(
      churchBaroqueFootprint({ ...PLAIN, bellTower: { height: 30, position: 'left' } }),
    ).toEqual({ minX: -16, maxX: 10, minZ: -40, maxZ: 0 });
  });
});

describe('placeholder', () => {
  it('dispatches on the kind', () => {
    expect(placeholderFootprint(PLAIN)).toEqual(churchBaroqueFootprint(PLAIN));
    expect(placeholderGeometry(PLAIN, NO_FOUNDATION).getAttribute('position').array).toEqual(
      churchBaroqueGeometry(PLAIN, NO_FOUNDATION).getAttribute('position').array,
    );
  });
});
