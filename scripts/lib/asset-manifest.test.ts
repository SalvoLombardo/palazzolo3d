import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  ASSET_MANIFEST_MODULE,
  assetManifestPlugin,
  buildAssetManifest,
  readAssetManifest,
} from './asset-manifest.ts';
import { fakeGlb } from './glb.fixture.ts';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

describe('buildAssetManifest', () => {
  it('lists every model by assetId with hash, size, draw calls and triangles', () => {
    const church = fakeGlb({ primitives: [{ triangles: 1200 }, { triangles: 300 }] });
    const pillar = fakeGlb({ primitives: [{ triangles: 12 }] });
    const manifest = buildAssetManifest([
      { name: 'test-pillar.glb', bytes: pillar },
      { name: 'san-sebastiano.glb', bytes: church },
    ]);
    expect(manifest).toEqual({
      models: {
        'san-sebastiano': {
          file: 'models/san-sebastiano.glb',
          sha256: sha256(church),
          bytes: church.byteLength,
          drawCalls: 2,
          triangles: 1500,
        },
        'test-pillar': {
          file: 'models/test-pillar.glb',
          sha256: sha256(pillar),
          bytes: pillar.byteLength,
          drawCalls: 1,
          triangles: 12,
        },
      },
    });
    // In ordine alfabetico, qualunque sia l'ordine dei file: build riproducibili.
    expect(Object.keys(manifest.models)).toEqual(['san-sebastiano', 'test-pillar']);
  });

  it('ignores hidden system files such as .DS_Store', () => {
    expect(buildAssetManifest([{ name: '.DS_Store', bytes: new Uint8Array(4) }])).toEqual({
      models: {},
    });
  });

  it.each(['San Sebastiano.glb', 'san_sebastiano.glb', 'san-sebastiano.gltf', 'notes.txt'])(
    'stops on a file named "%s"',
    (name) => {
      expect(() => buildAssetManifest([{ name, bytes: fakeGlb({}) }])).toThrow(
        `models/${name}: only models named <assetId>.glb in kebab-case belong here`,
      );
    },
  );

  it('stops on a file that is not a GLB', () => {
    expect(() =>
      buildAssetManifest([{ name: 'rotto.glb', bytes: new TextEncoder().encode('{}') }]),
    ).toThrow('models/rotto.glb: not a readable GLB file');
  });
});

describe('readAssetManifest', () => {
  it('reads the files of a folder, skipping subfolders; a missing folder has no models', () => {
    const directory = mkdtempSync(join(tmpdir(), 'models-'));
    writeFileSync(join(directory, 'chiesa.glb'), fakeGlb({ primitives: [{ triangles: 5 }] }));
    mkdirSync(join(directory, 'sorgenti'));
    expect(Object.keys(readAssetManifest(directory).models)).toEqual(['chiesa']);
    expect(readAssetManifest(join(directory, 'assente'))).toEqual({ models: {} });
  });
});

describe('assetManifestPlugin', () => {
  it('serves the manifest of the folder as a virtual module', () => {
    const directory = mkdtempSync(join(tmpdir(), 'models-'));
    writeFileSync(join(directory, 'chiesa.glb'), fakeGlb({ primitives: [{ triangles: 5 }] }));
    const plugin = assetManifestPlugin(directory);
    const resolveId = plugin.resolveId as (id: string) => string | undefined;
    const load = plugin.load as (id: string) => string | undefined;

    const resolved = resolveId(ASSET_MANIFEST_MODULE);
    expect(resolved).toBe(`\0${ASSET_MANIFEST_MODULE}`);
    expect(resolveId('./altro.ts')).toBeUndefined();
    expect(load('altro')).toBeUndefined();
    const code = load(resolved ?? '');
    expect(code).toMatch(/^export default \{"models":\{"chiesa":\{"file":"models\/chiesa.glb"/);
  });
});
