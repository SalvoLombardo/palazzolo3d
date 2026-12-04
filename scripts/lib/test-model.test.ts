import { describe, expect, it } from 'vitest';

import { ASHLAR_DEFAULTS, ashlarTexture, boxGeometry, seededRandom } from './test-model.ts';

describe('seededRandom', () => {
  it('repeats the same sequence for the same seed and stays in [0, 1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const values = Array.from({ length: 100 }, () => a());
    expect(Array.from({ length: 100 }, () => b())).toEqual(values);
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(seededRandom(43)()).not.toBe(values[0]);
  });
});

describe('ashlarTexture', () => {
  const texture = ashlarTexture();
  const pixel = (x: number, y: number): number[] => {
    const offset = (y * texture.width + x) * 3;
    return [...texture.pixels.subarray(offset, offset + 3)];
  };
  const isMortar = ([red]: number[]): boolean => (red ?? 0) < 175;

  it('is a power-of-two square RGB image, identical on every run', () => {
    expect(texture.width).toBe(256);
    expect(texture.height).toBe(256);
    expect(texture.pixels).toHaveLength(256 * 256 * 3);
    expect(ashlarTexture().pixels).toEqual(texture.pixels);
  });

  it('draws a mortar bed at the top of every course, so the texture tiles vertically', () => {
    const courseHeight = 256 / ASHLAR_DEFAULTS.courses;
    for (let course = 0; course < ASHLAR_DEFAULTS.courses; course += 1) {
      for (let row = 0; row < ASHLAR_DEFAULTS.mortarPx; row += 1) {
        const y = course * courseHeight + row;
        expect(isMortar(pixel(17, y)), `row ${String(y)}`).toBe(true);
      }
      // A metà del filare la pietra prevale sui giunti verticali.
      const middle = course * courseHeight + courseHeight / 2;
      const stone = Array.from({ length: 256 }, (_, x) => !isMortar(pixel(x, middle)));
      expect(stone.filter(Boolean).length).toBeGreaterThan(256 * 0.9);
    }
  });

  it('has at least one vertical joint per course and staggers them between courses', () => {
    const jointsOf = (y: number): number[] =>
      Array.from({ length: 256 }, (_, x) => x).filter(
        (x) => isMortar(pixel(x, y)) && !isMortar(pixel((x + 255) % 256, y)),
      );
    const rows = [32, 96, 160, 224].map(jointsOf);
    for (const joints of rows) expect(joints.length).toBeGreaterThan(0);
    expect(new Set(rows.map((joints) => joints.join(','))).size).toBeGreaterThan(1);
  });

  it('rejects sizes that do not split into whole courses', () => {
    expect(() => ashlarTexture({ ...ASHLAR_DEFAULTS, courses: 3 })).toThrow(/divisible/);
  });
});

describe('boxGeometry', () => {
  const box = boxGeometry([3, 5, 2], 2.5);
  const vertex = (array: Float32Array, index: number, size: number): number[] => [
    ...array.subarray(index * size, index * size + size),
  ];

  it('has 4 vertices and 2 triangles per face', () => {
    expect(box.positions).toHaveLength(24 * 3);
    expect(box.normals).toHaveLength(24 * 3);
    expect(box.uvs).toHaveLength(24 * 2);
    expect(box.indices).toHaveLength(36);
  });

  it('stands on the origin: base at y = 0, centred on X and Z', () => {
    const axis = (index: number) => [...box.positions].filter((_, i) => i % 3 === index);
    expect([Math.min(...axis(0)), Math.max(...axis(0))]).toEqual([-1.5, 1.5]);
    expect([Math.min(...axis(1)), Math.max(...axis(1))]).toEqual([0, 5]);
    expect([Math.min(...axis(2)), Math.max(...axis(2))]).toEqual([-1, 1]);
  });

  it('winds every triangle counter-clockwise seen from outside (front faces outwards)', () => {
    for (let triangle = 0; triangle < 12; triangle += 1) {
      const [a, b, c] = [0, 1, 2].map((corner) =>
        vertex(box.positions, box.indices[triangle * 3 + corner] ?? 0, 3),
      ) as [number[], number[], number[]];
      const ab = [0, 1, 2].map((i) => (b[i] ?? 0) - (a[i] ?? 0));
      const ac = [0, 1, 2].map((i) => (c[i] ?? 0) - (a[i] ?? 0));
      const cross = [
        (ab[1] ?? 0) * (ac[2] ?? 0) - (ab[2] ?? 0) * (ac[1] ?? 0),
        (ab[2] ?? 0) * (ac[0] ?? 0) - (ab[0] ?? 0) * (ac[2] ?? 0),
        (ab[0] ?? 0) * (ac[1] ?? 0) - (ab[1] ?? 0) * (ac[0] ?? 0),
      ];
      const normal = vertex(box.normals, box.indices[triangle * 3] ?? 0, 3);
      const dot = cross.reduce((sum, value, i) => sum + value * (normal[i] ?? 0), 0);
      expect(dot, `triangle ${String(triangle)}`).toBeGreaterThan(0);
    }
  });

  it('scales UVs by metres, so the texture keeps the same size on every face', () => {
    // Faccia frontale (+Z): 3 m × 5 m → u fino a 1,2, v fino a 2.
    const frontUvs = [0, 1, 2, 3].map((index) => vertex(box.uvs, index, 2));
    expect(frontUvs).toEqual([
      [0, 2],
      [1.2000000476837158, 2],
      [1.2000000476837158, 0],
      [0, 0],
    ]);
  });
});
