import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  parseWorldManifest,
  WorldManifestSchema,
  worldManifestRuleViolations,
} from './worldManifest.ts';

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

// Il manifest vero, generato dalla pipeline e versionato: il contratto deve valere su di lui.
const manifest = readJson('../../../public/world/manifest.json') as Record<string, unknown>;

interface RuleCase {
  name: string;
  override: Record<string, unknown>;
  error?: string;
}
// Stessi casi di `pipeline/tests/test_manifest.py`.
const ruleCases = readJson('../../../tests/fixtures/world-manifest-rule-cases.json') as {
  cases: RuleCase[];
  valid: RuleCase[];
};

const withTerrainFile = (file: string): Record<string, unknown> => {
  const parsed = WorldManifestSchema.parse(manifest);
  const [first] = parsed.zones;
  if (!first) throw new Error('the manifest has no zones');
  return {
    ...manifest,
    zones: [{ ...first, layers: { terrain: { ...first.layers.terrain, file } } }],
  };
};

describe('public/world/manifest.json', () => {
  it('matches the schema and its cross-field rules', () => {
    const parsed = WorldManifestSchema.parse(manifest);
    expect(worldManifestRuleViolations(parsed)).toEqual([]);
  });

  it('uses the scene origin of content/world.json', () => {
    const world = readJson('../../../content/world.json') as {
      origin: { easting: number; northing: number; elevation: number };
    };
    const { origin } = WorldManifestSchema.parse(manifest);
    expect(origin).toEqual({
      easting: world.origin.easting,
      northing: world.origin.northing,
      elevation: world.origin.elevation,
    });
  });
});

describe('WorldManifestSchema', () => {
  it.each([
    ['another format version', { formatVersion: 2 }],
    ['another crs', { crs: 'EPSG:4326' }],
    ['an unknown field', { extra: true }],
    ['no zones', { zones: [] }],
    ['no sources', { sources: [] }],
  ])('rejects %s', (_label, override) => {
    expect(WorldManifestSchema.safeParse({ ...manifest, ...override }).success).toBe(false);
  });

  // Il motore risolve i file accanto al manifest: nessuna forma deve poter puntare altrove.
  it.each([
    'https://example.org/terrain.glb',
    '//example.org/terrain.glb',
    '/terrain/piazza.glb',
    '../models/piazza.glb',
    'terrain/../../piazza.glb',
    'terrain/piazza.gltf',
    'terrain/Piazza.glb',
  ])('rejects the terrain file %s', (file) => {
    expect(WorldManifestSchema.safeParse(withTerrainFile(file)).success).toBe(false);
  });

  it('accepts nested relative paths', () => {
    const result = WorldManifestSchema.safeParse(withTerrainFile('terrain/lod-1/piazza.glb'));
    expect(result.success).toBe(true);
  });
});

describe('worldManifestRuleViolations', () => {
  it.each(ruleCases.cases)('reports $name', ({ override, error }) => {
    const parsed = WorldManifestSchema.parse({ ...manifest, ...override });
    expect(worldManifestRuleViolations(parsed)).toContain(error);
  });

  it.each(ruleCases.valid)('accepts $name', ({ override }) => {
    const parsed = WorldManifestSchema.parse({ ...manifest, ...override });
    expect(worldManifestRuleViolations(parsed)).toEqual([]);
  });
});

describe('parseWorldManifest', () => {
  it('returns the typed manifest', () => {
    expect(parseWorldManifest(manifest).zones.length).toBeGreaterThan(0);
  });

  it('explains what is wrong with the shape', () => {
    expect(() => parseWorldManifest({ ...manifest, crs: 'EPSG:4326' })).toThrow(
      /Invalid world manifest:.*crs/s,
    );
  });

  it('reports broken cross-field rules', () => {
    const [firstCase] = ruleCases.cases;
    expect(() => parseWorldManifest({ ...manifest, ...firstCase?.override })).toThrow(
      `Inconsistent world manifest: ${firstCase?.error ?? ''}`,
    );
  });
});
