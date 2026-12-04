import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import { moduleBoundaries } from '../../eslint/module-boundaries.js';
import { safeDom } from '../../eslint/safe-dom.js';

/**
 * Verifica che le regole di architettura e di sicurezza funzionino davvero.
 *
 * Il codice di prova non esiste su disco: `lintText` lo analizza come se si trovasse
 * nel percorso indicato. Si usano solo le regole di progetto (senza informazioni di
 * tipo), perché è il comportamento di QUESTE regole che vogliamo fissare.
 */
const eslint = new ESLint({
  cwd: process.cwd(),
  overrideConfigFile: true,
  overrideConfig: [
    { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
    ...moduleBoundaries,
    safeDom,
  ],
});

async function ruleIdsFor(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  if (result === undefined) throw new Error('ESLint returned no result');
  return result.messages.map((message) => message.ruleId ?? `fatal: ${message.message}`);
}

describe('module boundaries', () => {
  it.each([
    ["import { boot } from '../app/viewer';", 'app'],
    ["import { LOCALES } from '../../i18n';", 'i18n'],
    ["import place from '../../content/places/x.json';", 'content'],
    ["import { getCollection } from 'astro:content';", 'astro virtual module'],
    ["import { defineConfig } from 'astro/config';", 'astro package'],
  ])('forbids the engine from importing %s (%s)', async (code) => {
    expect(await ruleIdsFor('src/engine/core/Engine.ts', code)).toContain('no-restricted-imports');
  });

  it('allows the engine to import three.js and its own modules', async () => {
    const code = "import { Scene } from 'three';\nimport { utmToScene } from '../geo/convert';";
    expect(await ruleIdsFor('src/engine/world/World.ts', code)).toEqual([]);
  });

  it('forbids app/ from reaching into engine internals', async () => {
    const code = "import { AssetManager } from '../engine/assets/AssetManager';";
    expect(await ruleIdsFor('src/app/viewer.ts', code)).toContain('no-restricted-imports');
  });

  it.each([["import { Engine } from '../engine';"], ["import { Engine } from '../engine/index';"]])(
    'allows app/ to use the engine public API: %s',
    async (code) => {
      expect(await ruleIdsFor('src/app/viewer.ts', code)).toEqual([]);
    },
  );

  it('forbids pages from importing the engine directly', async () => {
    const code = "import { Engine } from '../../engine';";
    expect(await ruleIdsFor('src/pages/it/helpers.ts', code)).toContain('no-restricted-imports');
  });
});

describe('safe DOM', () => {
  it.each([
    ['element.innerHTML = text;'],
    ['element.outerHTML = text;'],
    ["element.insertAdjacentHTML('beforeend', text);"],
    ['document.write(text);'],
  ])('forbids HTML sink: %s', async (code) => {
    expect(await ruleIdsFor('src/app/card.ts', code)).toContain('no-restricted-syntax');
  });

  it.each([['element.textContent = text;'], ['const html = element.innerHTML;']])(
    'allows safe usage: %s',
    async (code) => {
      expect(await ruleIdsFor('src/app/card.ts', code)).toEqual([]);
    },
  );
});
