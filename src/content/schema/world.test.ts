import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { WorldSchema, worldRuleViolations } from './world.ts';

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

const world = readJson('../../../content/world.json') as Record<string, unknown>;

interface RuleCase {
  name: string;
  override: Record<string, unknown>;
  error?: string;
}
// Stessi casi di `pipeline/tests/test_world.py`: le regole devono valere uguali nei due linguaggi.
const ruleCases = readJson('../../../tests/fixtures/world-rule-cases.json') as {
  cases: RuleCase[];
  valid: RuleCase[];
};

describe('content/world.json', () => {
  it('matches the schema and its cross-field rules', () => {
    const parsed = WorldSchema.parse(world);
    expect(worldRuleViolations(parsed)).toEqual([]);
  });
});

describe('WorldSchema', () => {
  it.each([
    ['another crs', { crs: 'EPSG:4326' }],
    ['an unknown field', { extra: true }],
    ['inverted bounds', { aoi: { minEasting: 2, minNorthing: 0, maxEasting: 1, maxNorthing: 1 } }],
    ['a non-slug zone id', { zones: [{ id: 'Piazza Grande', name: 'x', bounds: {} }] }],
    ['no zones', { zones: [] }],
  ])('rejects %s', (_label, override) => {
    expect(WorldSchema.safeParse({ ...world, ...override }).success).toBe(false);
  });
});

describe('worldRuleViolations (shared cases)', () => {
  it.each(ruleCases.cases)('rejects: $name', ({ override, error }) => {
    const parsed = WorldSchema.parse({ ...world, ...override });
    expect(worldRuleViolations(parsed).join('\n')).toContain(error);
  });

  it.each(ruleCases.valid)('accepts: $name', ({ override }) => {
    expect(worldRuleViolations(WorldSchema.parse({ ...world, ...override }))).toEqual([]);
  });
});
