/**
 * Genera il modello di prova `public/models/test-pillar.glb` (M1.6): un pilastro in conci di
 * calcare, compresso come lo saranno i modelli veri (docs/asset-pipeline.md):
 *
 * - texture procedurale → PNG → **KTX2 / Basis Universal ETC1S** con mipmap (KTX-Software in
 *   Docker, `tools/ktx/Dockerfile`);
 * - geometria → **meshopt** (`EXT_meshopt_compression`, normali con filtro ottaedrico e quindi
 *   `KHR_mesh_quantization`), con glTF Transform e l'encoder ufficiale di meshoptimizer.
 *
 * Il file generato è versionato: la CI non ha bisogno di Docker per i test. Va rigenerato solo
 * se cambia questo script: `node scripts/build-test-model.ts` (richiede Docker).
 * I modelli veri passano invece da `npm run assets:build` (M4.4.3), che usa lo stesso encoder.
 */
import { writeFileSync } from 'node:fs';

import { Document, NodeIO } from '@gltf-transform/core';
import {
  EXTMeshoptCompression,
  KHRMeshQuantization,
  KHRTextureBasisu,
} from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';

import { dockerTextureEncoder } from './lib/ktx.ts';
import { encodePng } from './lib/png.ts';
import { ashlarTexture, boxGeometry } from './lib/test-model.ts';

const OUTPUT = 'public/models/test-pillar.glb';
/** Dimensioni del pilastro in metri (larghezza X, altezza Y, profondità Z). */
const PILLAR_SIZE = [3, 5, 3] as const;
/** La texture copre 2,5 m: filari alti circa 60 cm, come i conci delle murature locali. */
const METERS_PER_TILE = 2.5;

async function buildDocument(ktx2: Uint8Array): Promise<Document> {
  const document = new Document();
  document.getRoot().getAsset().generator = 'palazzolo3d scripts/build-test-model.ts';
  const buffer = document.createBuffer();

  // Estensioni "required": un loader che non le conosce deve rifiutare il file invece di
  // mostrarlo sbagliato (texture mancanti, geometria illeggibile).
  document.createExtension(KHRTextureBasisu).setRequired(true);
  document.createExtension(KHRMeshQuantization).setRequired(true);
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });

  const geometry = boxGeometry(PILLAR_SIZE, METERS_PER_TILE);
  const accessor = (
    type: 'VEC3' | 'VEC2' | 'SCALAR',
    array: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
  ) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);

  const texture = document
    .createTexture('limestone-ashlar')
    .setMimeType('image/ktx2')
    .setImage(ktx2);
  const material = document
    .createMaterial('limestone')
    .setBaseColorTexture(texture)
    .setRoughnessFactor(0.9)
    .setMetallicFactor(0);

  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', geometry.positions))
    .setAttribute('NORMAL', accessor('VEC3', geometry.normals))
    .setAttribute('TEXCOORD_0', accessor('VEC2', geometry.uvs))
    .setIndices(accessor('SCALAR', geometry.indices))
    .setMaterial(material);
  const mesh = document.createMesh('pillar').addPrimitive(primitive);
  const node = document.createNode('pillar').setMesh(mesh);
  document.createScene('test-pillar').addChild(node);

  await MeshoptEncoder.ready;
  return document;
}

// ETC1S (`basis-lz`, uso `color`): la variante di Basis per il colore base, molto compatta.
const ktx2 = await dockerTextureEncoder()(encodePng(ashlarTexture()), 'color');
const document = await buildDocument(ktx2);
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const glb = await io.writeBinary(document);
writeFileSync(OUTPUT, glb);
console.log(
  `✓ ${OUTPUT}: ${String(glb.byteLength)} bytes (texture KTX2 ${String(ktx2.byteLength)} bytes)`,
);
