import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { exportedSchemas } from './schemas.ts';

describe('exported JSON Schemas', () => {
  it.each(Object.entries(exportedSchemas()))(
    'schemas/%s is up to date (run `npm run schema:export`)',
    (file, content) => {
      const committed = readFileSync(new URL(`../../schemas/${file}`, import.meta.url), 'utf8');
      expect(committed).toBe(content);
    },
  );

  it('closes every object to unknown fields', () => {
    const world = JSON.parse(exportedSchemas()['world.schema.json'] ?? '{}') as {
      additionalProperties?: boolean;
    };
    expect(world.additionalProperties).toBe(false);
  });
});
