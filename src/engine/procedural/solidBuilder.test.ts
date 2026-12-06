import { describe, expect, it } from 'vitest';

import type { BufferGeometry } from 'three';

import {
  addBox,
  addCylinderY,
  addDome,
  addPrismZ,
  addPyramid,
  SolidBuilder,
  type Vec3,
} from './solidBuilder.ts';

/** I triangoli della geometria: tre vertici e le tre normali. */
function triangles(geometry: BufferGeometry): { corners: Vec3[]; normals: Vec3[] }[] {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const result = [];
  for (let t = 0; t < position.count / 3; t += 1) {
    const at = (attribute: typeof position, i: number): Vec3 => [
      attribute.getX(t * 3 + i),
      attribute.getY(t * 3 + i),
      attribute.getZ(t * 3 + i),
    ];
    result.push({
      corners: [at(position, 0), at(position, 1), at(position, 2)],
      normals: [at(normal, 0), at(normal, 1), at(normal, 2)],
    });
  }
  return result;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/**
 * Ogni triangolo di un solido convesso: visto da fuori ha i vertici in senso antiorario (la
 * sua normale geometrica si allontana dal punto interno), e le normali salvate, lunghe 1,
 * stanno dalla stessa parte. Se un triangolo fosse girato, la GPU non lo disegnerebbe.
 */
function expectOutward(geometry: BufferGeometry, interior: Vec3): void {
  for (const { corners, normals } of triangles(geometry)) {
    const [a, b, c] = corners as [Vec3, Vec3, Vec3];
    const geometric = cross(sub(b, a), sub(c, a));
    expect(dot(geometric, sub(a, interior))).toBeGreaterThan(0);
    for (const normal of normals) {
      expect(Math.hypot(...normal)).toBeCloseTo(1, 5);
      expect(dot(normal, geometric)).toBeGreaterThan(0);
    }
  }
}

describe('SolidBuilder', () => {
  it('builds a box of 12 outward triangles with its bounding box', () => {
    const builder = new SolidBuilder();
    addBox(builder, [-1, 0, 2], [3, 5, 4]);
    const geometry = builder.build();

    expect(builder.triangleCount).toBe(12);
    expect(geometry.index).toBeNull();
    expect(geometry.boundingBox?.min.toArray()).toEqual([-1, 0, 2]);
    expect(geometry.boundingBox?.max.toArray()).toEqual([3, 5, 4]);
    expectOutward(geometry, [1, 2.5, 3]);
  });

  it('orients the faces whatever the order of the profile points', () => {
    const clockwise = new SolidBuilder();
    addPrismZ(
      clockwise,
      [
        [0, 0],
        [0, 2],
        [1, 3],
        [2, 2],
        [2, 0],
      ],
      0,
      4,
    );
    expectOutward(clockwise.build(), [1, 1, 2]);
  });

  it('builds outward pyramids, cylinders and domes', () => {
    const pyramid = new SolidBuilder();
    addPyramid(pyramid, [0, 0], [2, 2], 10, 14);
    expect(pyramid.triangleCount).toBe(2 + 4);
    expectOutward(pyramid.build(), [1, 11, 1]);

    const cylinder = new SolidBuilder();
    addCylinderY(cylinder, [5, 5], 2, 0, 3, 8);
    // Due basi di 8 lati (6 triangoli ciascuna) e 8 rettangoli.
    expect(cylinder.triangleCount).toBe(6 + 6 + 16);
    expectOutward(cylinder.build(), [5, 1.5, 5]);

    const dome = new SolidBuilder();
    addDome(dome, [0, 10, 0], 3, 8, 4);
    // Base (6), 4 fasce di 8 spicchi (2 triangoli), meno 8 triangoli degeneri in cima.
    expect(dome.triangleCount).toBe(6 + 4 * 8 * 2 - 8);
    const geometry = dome.build();
    expectOutward(geometry, [0, 11, 0]);
    expect(geometry.boundingBox?.max.y).toBeCloseTo(13);
    expect(geometry.boundingBox?.min.y).toBeCloseTo(10);
  });

  it('skips degenerate triangles (three aligned points)', () => {
    const builder = new SolidBuilder();
    builder.face(
      [
        [0, 0, 0],
        [1, 1, 1],
        [2, 2, 2],
      ],
      [0, -1, 0],
    );
    expect(builder.triangleCount).toBe(0);
  });
});
