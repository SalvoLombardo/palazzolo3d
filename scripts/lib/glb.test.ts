import { describe, expect, it } from 'vitest';

import { glbDrawStats } from './glb.ts';
import { fakeGlb } from './glb.fixture.ts';

describe('glbDrawStats', () => {
  it('counts one draw call per primitive and the triangles from the indices', () => {
    const glb = fakeGlb({ primitives: [{ triangles: 338 }, { triangles: 2712 }] });
    expect(glbDrawStats(glb)).toEqual({ drawCalls: 2, triangles: 3050 });
  });

  it('counts every node that draws a mesh, and triangles without indices', () => {
    const glb = fakeGlb({
      json: {
        nodes: [{ mesh: 0 }, { mesh: 0 }, {}],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        accessors: [{ count: 9 }],
      },
    });
    expect(glbDrawStats(glb)).toEqual({ drawCalls: 2, triangles: 6 });
  });

  it('draws lines and points without triangles', () => {
    const glb = fakeGlb({
      json: {
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 1 }] }],
        accessors: [{ count: 10 }],
      },
    });
    expect(glbDrawStats(glb)).toEqual({ drawCalls: 1, triangles: 0 });
  });

  it('rejects files that are not GLB', () => {
    expect(glbDrawStats(new Uint8Array(4))).toBeUndefined();
    expect(glbDrawStats(new Uint8Array(1024))).toBeUndefined();
    const broken = fakeGlb({ primitives: [] });
    broken.fill(0x7b, 20, 24); // "{{{{": JSON illeggibile
    expect(glbDrawStats(broken)).toBeUndefined();
  });
});
