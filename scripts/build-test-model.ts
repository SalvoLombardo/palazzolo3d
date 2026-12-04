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
 * La pipeline completa degli asset (validazione, budget, Blender) arriverà in M4.4.3.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Document, NodeIO } from '@gltf-transform/core';
import {
  EXTMeshoptCompression,
  KHRMeshQuantization,
  KHRTextureBasisu,
} from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';

import { encodePng } from './lib/png.ts';
import { ashlarTexture, boxGeometry } from './lib/test-model.ts';

const OUTPUT = 'public/models/test-pillar.glb';
const KTX_IMAGE = 'palazzolo3d-ktx';
/** Dimensioni del pilastro in metri (larghezza X, altezza Y, profondità Z). */
const PILLAR_SIZE = [3, 5, 3] as const;
/** La texture copre 2,5 m: filari alti circa 60 cm, come i conci delle murature locali. */
const METERS_PER_TILE = 2.5;

function encodeKtx2(png: Buffer): Buffer {
  const workDir = mkdtempSync(join(tmpdir(), 'palazzolo3d-ktx-'));
  try {
    writeFileSync(join(workDir, 'texture.png'), png);
    execFileSync('docker', ['build', '--quiet', '--tag', KTX_IMAGE, 'tools/ktx'], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    // ETC1S (`basis-lz`): la variante di Basis per il colore base, molto compatta;
    // UASTC (più fedele) sarà usata per normal map e ORM (asset-pipeline.md, passo 4).
    execFileSync(
      'docker',
      [
        'run',
        '--rm',
        '--volume',
        `${workDir}:/data`,
        KTX_IMAGE,
        'ktx',
        'create',
        '--format',
        'R8G8B8_SRGB',
        '--encode',
        'basis-lz',
        // Il PNG non dichiara lo spazio colore: lo si dichiara qui. Il colore base è sRGB
        // (docs/glossary-3d.md#spazio-colore-e-tone-mapping), la GPU lo linearizza leggendolo.
        '--assign-tf',
        'srgb',
        '--generate-mipmap',
        '/data/texture.png',
        '/data/texture.ktx2',
      ],
      { stdio: 'inherit' },
    );
    return readFileSync(join(workDir, 'texture.ktx2'));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function buildDocument(ktx2: Buffer): Promise<Document> {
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
    .setImage(new Uint8Array(ktx2));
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

const ktx2 = encodeKtx2(encodePng(ashlarTexture()));
const document = await buildDocument(ktx2);
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const glb = await io.writeBinary(document);
writeFileSync(OUTPUT, glb);
console.log(
  `✓ ${OUTPUT}: ${String(glb.byteLength)} bytes (texture KTX2 ${String(ktx2.byteLength)} bytes)`,
);
