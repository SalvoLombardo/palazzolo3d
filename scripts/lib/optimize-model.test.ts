import { Document, NodeIO, type Material } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import validator from 'gltf-validator';
import { MeshoptDecoder } from 'meshoptimizer';
import { describe, expect, it } from 'vitest';

import type { TextureUse } from './ktx.ts';
import { encodePng } from './png.ts';
import { ModelBuildError, optimizeModel, type ModelLimits } from './optimize-model.ts';

/** I limiti di budgets.json, abbastanza larghi da non intervenire se non nei test che li stringono. */
const LIMITS: ModelLimits = {
  maxModelMiB: 3,
  maxModelDrawCalls: 16,
  maxModelTriangles: 60_000,
  maxMaterials: 8,
  maxColorTextureSize: 2048,
  maxDataTextureSize: 1024,
};

interface SourceOptions {
  /** Scatole da 12 triangoli, una mesh ciascuna; `material` è l'indice del materiale. */
  boxes?: readonly { size: number; material?: number }[];
  materials?: number;
  baseColor?: { width: number; height: number };
  normal?: { width: number; height: number };
  /** Usa la stessa immagine come colore base e come normal map (errore di modellazione). */
  sharedTexture?: boolean;
  /** Un indice che punta a un vertice inesistente: errore per il validatore. */
  brokenIndices?: boolean;
}

/** Un GLB come quelli che esporta Blender: float32, non quantizzato, PNG incorporati. */
async function sourceGlb({
  boxes = [{ size: 1 }],
  materials = 1,
  baseColor,
  normal,
  sharedTexture = false,
  brokenIndices = false,
}: SourceOptions = {}): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const png = (width: number, height: number, value: number) =>
    encodePng({ width, height, pixels: new Uint8Array(width * height * 3).fill(value) });
  // Colori diversi: gltfpack unisce i materiali identici, e qui devono restare distinti.
  const palette: Material[] = Array.from({ length: materials }, (_, index) =>
    document.createMaterial(`stone-${index}`).setBaseColorFactor([1, 1 - index / 10, 0.8, 1]),
  );
  const first = palette[0];
  if (first !== undefined && baseColor !== undefined) {
    const texture = document
      .createTexture('base')
      .setMimeType('image/png')
      .setImage(png(baseColor.width, baseColor.height, 200));
    first.setBaseColorTexture(texture);
    if (sharedTexture) first.setNormalTexture(texture);
  }
  if (first !== undefined && normal !== undefined) {
    first.setNormalTexture(
      document
        .createTexture('normal')
        .setMimeType('image/png')
        .setImage(png(normal.width, normal.height, 128)),
    );
  }

  const scene = document.createScene();
  boxes.forEach(({ size, material = 0 }, index) => {
    // Un cubo di lato `size` con 24 vertici (4 per faccia, normali nette) e 12 triangoli.
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let axis = 0; axis < 3; axis += 1) {
      for (const sign of [-1, 1]) {
        const base = positions.length / 3;
        const u = (axis + 1) % 3;
        const v = (axis + 2) % 3;
        for (const [a, b] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ] as const) {
          const point = [0, 0, 0];
          point[axis] = (sign * size) / 2;
          point[u] = (a * size) / 2;
          point[v] = (b * size) / 2;
          positions.push(...point);
          const direction = [0, 0, 0];
          direction[axis] = sign;
          normals.push(...direction);
          uvs.push((a + 1) / 2, (b + 1) / 2);
        }
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    if (brokenIndices) indices[0] = 99;
    const accessor = (
      type: 'VEC3' | 'VEC2' | 'SCALAR',
      array: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
    ) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const primitive = document
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(positions)))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(normals)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(uvs)))
      .setIndices(accessor('SCALAR', new Uint16Array(indices)))
      .setMaterial(palette[material] ?? null);
    const mesh = document.createMesh(`part-${index}`).addPrimitive(primitive);
    scene.addChild(
      document
        .createNode(`part-${index}`)
        .setMesh(mesh)
        .setTranslation([index * 3, 0, 0]),
    );
  });
  return new NodeIO().writeBinary(document);
}

/** Un finto encoder KTX2: l'intestazione del formato seguita dall'uso, per verificarlo. */
function fakeEncoder() {
  const calls: TextureUse[] = [];
  const encode = (_png: Uint8Array, use: TextureUse) => {
    calls.push(use);
    const identifier = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
    return Promise.resolve(Uint8Array.of(...identifier, ...new TextEncoder().encode(use)));
  };
  return { calls, encode };
}

function glbJson(glb: Uint8Array): {
  extensionsRequired?: string[];
  images?: { mimeType?: string }[];
} {
  const length = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + length))) as ReturnType<
    typeof glbJson
  >;
}

async function problemsOf(promise: Promise<unknown>): Promise<readonly string[]> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ModelBuildError) return error.problems;
    throw error;
  }
  throw new Error('expected a ModelBuildError');
}

describe('optimizeModel', () => {
  it('merges the parts that share a material, quantizes and compresses them', async () => {
    const { calls, encode } = fakeEncoder();
    const result = await optimizeModel(
      await sourceGlb({ boxes: [{ size: 1 }, { size: 2 }, { size: 3 }] }),
      LIMITS,
      encode,
    );
    expect(result).toMatchObject({ drawCalls: 1, triangles: 36, materials: 1, textures: [] });
    expect(glbJson(result.glb).extensionsRequired?.sort()).toEqual([
      'EXT_meshopt_compression',
      'KHR_mesh_quantization',
    ]);
    expect(calls).toEqual([]);
  });

  it('encodes colour textures as colour and the others as data, into KTX2', async () => {
    const { calls, encode } = fakeEncoder();
    const result = await optimizeModel(
      await sourceGlb({ baseColor: { width: 8, height: 4 }, normal: { width: 4, height: 4 } }),
      LIMITS,
      encode,
    );
    expect([...calls].sort()).toEqual(['color', 'data']);
    expect([...result.textures].sort((a, b) => a.use.localeCompare(b.use))).toEqual([
      { use: 'color', size: '8×4' },
      { use: 'data', size: '4×4' },
    ]);
    const json = glbJson(result.glb);
    expect(json.extensionsRequired).toContain('KHR_texture_basisu');
    expect(json.images?.map((image) => image.mimeType)).toEqual(['image/ktx2', 'image/ktx2']);
  });

  it('writes a file that glTF-Validator accepts and glTF Transform reads back', async () => {
    const result = await optimizeModel(
      await sourceGlb({ baseColor: { width: 4, height: 4 } }),
      LIMITS,
      fakeEncoder().encode,
    );
    const report = await validator.validateBytes(result.glb, { writeTimestamp: false });
    expect(report.issues.numErrors).toBe(0);
    await MeshoptDecoder.ready;
    const document = await new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
      .readBinary(result.glb);
    const primitive = document.getRoot().listMeshes()[0]?.listPrimitives()[0];
    expect(primitive?.getIndices()?.getCount()).toBe(36);
  });

  it('is deterministic: the same export gives the same bytes', async () => {
    const source = await sourceGlb({ boxes: [{ size: 1 }, { size: 2 }] });
    const first = await optimizeModel(source, LIMITS, fakeEncoder().encode);
    const second = await optimizeModel(source, LIMITS, fakeEncoder().encode);
    expect(second.glb).toEqual(first.glb);
  });

  it('stops at the validation errors of the export, with a pointer to the culprit', async () => {
    const problems = await problemsOf(
      optimizeModel(await sourceGlb({ brokenIndices: true }), LIMITS, fakeEncoder().encode),
    );
    expect(problems[0]).toMatch(
      /^source: ACCESSOR_INDEX_OOB at \/meshes\/0\/primitives\/0\/indices: .*value 99/,
    );
  });

  it('refuses a model over the triangle budget', async () => {
    const problems = await problemsOf(
      optimizeModel(
        await sourceGlb({ boxes: [{ size: 1 }, { size: 2 }] }),
        { ...LIMITS, maxModelTriangles: 20 },
        fakeEncoder().encode,
      ),
    );
    expect(problems).toEqual(['24 triangles > 20']);
  });

  it('refuses a model over the draw call budget, counted after merging', async () => {
    const source = await sourceGlb({
      boxes: [{ size: 1 }, { size: 2, material: 1 }, { size: 3 }],
      materials: 2,
    });
    // Tre parti, ma solo due materiali: dopo l'unione restano due draw call.
    await expect(
      optimizeModel(source, { ...LIMITS, maxModelDrawCalls: 2 }, fakeEncoder().encode),
    ).resolves.toMatchObject({ drawCalls: 2 });
    expect(
      await problemsOf(
        optimizeModel(source, { ...LIMITS, maxModelDrawCalls: 1 }, fakeEncoder().encode),
      ),
    ).toEqual(['2 draw calls > 1: fewer materials or objects']);
  });

  it('refuses a model over the size budget', async () => {
    const problems = await problemsOf(
      optimizeModel(await sourceGlb(), { ...LIMITS, maxModelMiB: 0.0001 }, fakeEncoder().encode),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^0\.\d\d MiB > 0\.0001 MiB$/);
  });

  it('lists every texture and material problem of the export at once', async () => {
    const problems = await problemsOf(
      optimizeModel(
        await sourceGlb({
          materials: 3,
          baseColor: { width: 6, height: 4 },
          normal: { width: 8, height: 8 },
        }),
        { ...LIMITS, maxMaterials: 2, maxDataTextureSize: 4 },
        fakeEncoder().encode,
      ),
    );
    expect(problems).toEqual([
      '3 materials > 2: share materials between parts',
      'texture "base": 6×4, sides must be powers of 2 (512, 1024, 2048)',
      'texture "normal": 8×8 > 4×4 for a data texture',
    ]);
  });

  it('refuses an image used both as colour and as data', async () => {
    const problems = await problemsOf(
      optimizeModel(
        await sourceGlb({ baseColor: { width: 4, height: 4 }, sharedTexture: true }),
        LIMITS,
        fakeEncoder().encode,
      ),
    );
    expect(problems).toEqual([
      'texture "base": used both as colour and as data — use two separate images',
    ]);
  });
});
