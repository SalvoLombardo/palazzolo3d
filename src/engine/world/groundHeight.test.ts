import { describe, expect, it } from 'vitest';

import { GroundHeight, type SurfaceGeometry } from './groundHeight.ts';

/**
 * Un quadrato di `size` metri con l'angolo in (x0, z0), diviso in due triangoli, con la quota
 * data da `height` nei vertici. Con `skirt`, un triangolo verticale in più alla fine (come le
 * gonne della pipeline), escluso da `triangleCount`.
 */
function square(
  x0: number,
  z0: number,
  size: number,
  height: (x: number, z: number) => number,
  skirt = false,
): SurfaceGeometry {
  const corners = [
    [x0, z0],
    [x0 + size, z0],
    [x0 + size, z0 + size],
    [x0, z0 + size],
  ] as const;
  const positions = corners.flatMap(([x, z]) => [x, height(x, z), z]);
  const indices = [0, 2, 1, 0, 3, 2];
  if (skirt) {
    positions.push(x0, height(x0, z0) - 5, z0);
    indices.push(0, 1, 4);
  }
  return { positions, indices, triangleCount: 2 };
}

/** Un piano inclinato: la TIN lo rappresenta esattamente, quindi l'interpolazione deve tornare. */
const plane = (x: number, z: number): number => 600 + 0.1 * x - 0.05 * z;

describe('GroundHeight', () => {
  it('interpolates inside the triangles exactly like the surface', () => {
    const ground = new GroundHeight();
    ground.add('a', square(-50, -50, 100, plane));

    for (const [x, z] of [
      [0, 0],
      [-49, 49],
      [37.5, -12.25],
      [50, 50],
      [-50, -50],
    ] as const) {
      expect(ground.heightAt(x, z)).toBeCloseTo(plane(x, z), 9);
    }
  });

  it('answers undefined where there is no terrain', () => {
    const ground = new GroundHeight();
    expect(ground.heightAt(0, 0)).toBeUndefined();
    ground.add('a', square(0, 0, 10, plane));
    expect(ground.heightAt(-0.01, 5)).toBeUndefined();
    expect(ground.heightAt(500, 500)).toBeUndefined();
  });

  it('finds triangles that span many grid cells', () => {
    // Un solo quadrato di 1 km con celle da 20 m: ogni cella deve conoscerlo.
    const ground = new GroundHeight(20);
    ground.add('a', square(-500, -500, 1000, plane));
    expect(ground.heightAt(-499, 499)).toBeCloseTo(plane(-499, 499), 9);
    expect(ground.heightAt(321, -77)).toBeCloseTo(plane(321, -77), 9);
  });

  it('ignores the triangles after triangleCount (skirts)', () => {
    const ground = new GroundHeight();
    // La gonna scende di 5 m sotto il bordo: se contasse, il bordo risulterebbe più basso
    // in qualche punto e la quota più alta resterebbe comunque quella della superficie.
    ground.add(
      'a',
      square(0, 0, 10, () => 100, true),
    );
    expect(ground.heightAt(5, 0)).toBe(100);
  });

  it('returns the highest surface where two overlap', () => {
    const ground = new GroundHeight();
    ground.add(
      'low',
      square(0, 0, 10, () => 10),
    );
    ground.add(
      'high',
      square(5, 5, 10, () => 20),
    );
    expect(ground.heightAt(7, 7)).toBe(20);
    expect(ground.heightAt(2, 2)).toBe(10);
  });

  it('agrees on the shared edge of adjacent zones', () => {
    const ground = new GroundHeight();
    ground.add('west', square(-10, 0, 10, plane));
    ground.add('east', square(0, 0, 10, plane));
    expect(ground.heightAt(0, 3)).toBeCloseTo(plane(0, 3), 9);
  });

  it('removes and replaces surfaces by key', () => {
    const ground = new GroundHeight();
    ground.add(
      'a',
      square(0, 0, 10, () => 1),
    );
    ground.add(
      'a',
      square(0, 0, 10, () => 2),
    );
    expect(ground.size).toBe(1);
    expect(ground.heightAt(5, 5)).toBe(2);

    ground.remove('a');
    ground.remove('a');
    expect(ground.size).toBe(0);
    expect(ground.heightAt(5, 5)).toBeUndefined();
  });

  it('rejects a triangle count larger than the geometry', () => {
    expect(() => {
      new GroundHeight().add('a', { ...square(0, 0, 10, plane), triangleCount: 3 });
    }).toThrow('not 3');
  });

  it('ignores triangles that point to missing vertices', () => {
    const ground = new GroundHeight();
    ground.add('a', { positions: [0, 0, 0, 10, 0, 0], indices: [0, 1, 2], triangleCount: 1 });
    expect(ground.heightAt(1, 1)).toBeUndefined();
  });
});
