import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { describe, expect, it } from 'vitest';

import { compressGlb, readGlb } from './meshopt.ts';

/**
 * Un GLB quantizzato come quelli della pipeline: posizioni uint16 con scala sul nodo,
 * normali int8 normalizzate, un attributo dell'applicazione float32 e indici uint16.
 */
async function quantizedGlb(): Promise<Uint8Array> {
  const document = new Document();
  document.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = document.createBuffer();
  const accessor = (
    type: 'VEC3' | 'SCALAR',
    array: Uint16Array<ArrayBuffer> | Int8Array<ArrayBuffer> | Float32Array<ArrayBuffer>,
  ) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);

  const positions = new Uint16Array([0, 0, 0, 1000, 0, 0, 1000, 650, 0, 0, 650, 0]);
  const normals = new Int8Array([0, 0, 127, 0, 0, 127, 0, 0, 127, 0, 0, 127]);
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', positions))
    .setAttribute('NORMAL', accessor('VEC3', normals).setNormalized(true))
    .setAttribute('_BUILDING_ID', accessor('SCALAR', new Float32Array([0, 0, 1, 1])))
    .setIndices(accessor('SCALAR', new Uint16Array([0, 1, 2, 0, 2, 3])))
    .setMaterial(document.createMaterial('stone'));
  const mesh = document
    .createMesh('buildings')
    .addPrimitive(primitive)
    .setExtras({ ids: ['a'] });
  const node = document
    .createNode('buildings')
    .setMesh(mesh)
    .setTranslation([-10, 2, -5])
    .setScale([0.01, 0.01, 0.01]);
  document.createScene().addChild(node);
  return new NodeIO().registerExtensions([KHRMeshQuantization]).writeBinary(document);
}

const glbJson = (glb: Uint8Array): { extensionsRequired?: string[] } => {
  const length = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as {
    extensionsRequired?: string[];
  };
};

describe('compressGlb', () => {
  it('declares meshopt as required, next to the quantization', async () => {
    const compressed = await compressGlb(await quantizedGlb());
    expect(glbJson(compressed).extensionsRequired?.sort()).toEqual([
      'EXT_meshopt_compression',
      'KHR_mesh_quantization',
    ]);
  });

  it('is lossless: decoding gives back the same vertices, indices, transform and extras', async () => {
    const original = await readGlb(await quantizedGlb());
    const decoded = await readGlb(await compressGlb(await quantizedGlb()));

    const primitive = (document: typeof original) => {
      const found = document.getRoot().listMeshes()[0]?.listPrimitives()[0];
      if (found === undefined) throw new Error('No primitive');
      return found;
    };
    for (const name of ['POSITION', 'NORMAL', '_BUILDING_ID']) {
      const before = primitive(original).getAttribute(name);
      const after = primitive(decoded).getAttribute(name);
      expect(after?.getArray()).toEqual(before?.getArray());
      expect(after?.getNormalized()).toBe(before?.getNormalized());
    }
    expect(primitive(decoded).getIndices()?.getArray()).toEqual(
      primitive(original).getIndices()?.getArray(),
    );
    const node = decoded.getRoot().listNodes()[0];
    expect(node?.getTranslation()).toEqual([-10, 2, -5]);
    expect(node?.getScale()).toEqual([0.01, 0.01, 0.01]);
    expect(decoded.getRoot().listMeshes()[0]?.getExtras()).toEqual({ ids: ['a'] });
  });

  it('gives the same bytes every time', async () => {
    const input = await quantizedGlb();
    expect(await compressGlb(input)).toEqual(await compressGlb(input));
  });
});
