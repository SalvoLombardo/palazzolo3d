// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import astro from 'eslint-plugin-astro';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { moduleBoundaries } from './eslint/module-boundaries.js';
import { safeDom } from './eslint/safe-dom.js';

/**
 * Configurazione ESLint ("flat config").
 *
 * - Regole TypeScript *type-checked*: usano le informazioni del compilatore e trovano
 *   errori che il solo typecheck non segnala (promise non attese, any che si propagano…).
 * - Regole di accessibilità per i template Astro (jsx-a11y, profilo "strict").
 * - Regole di progetto: confini tra moduli e divieto dei sink HTML.
 * - Prettier si occupa SOLO della formattazione: eslint-config-prettier disattiva
 *   le regole stilistiche che entrerebbero in conflitto.
 */
export default defineConfig(
  {
    name: 'palazzolo/ignores',
    ignores: [
      'dist/**',
      '.astro/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'node_modules/**',
      // Progetto Python: ha i suoi strumenti (ruff, mypy), e .venv contiene codice di terzi.
      'pipeline/**',
      // Codice di terzi generato da Three.js (worker del decoder Basis, ADR-0008).
      'src/engine/assets/generated/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    name: 'palazzolo/typescript',
    languageOptions: {
      parserOptions: {
        // Il "project service" fa usare a ESLint lo stesso tsconfig.json del compilatore.
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.astro'],
      },
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // Gli import di soli tipi devono essere espliciti (coerente con verbatimModuleSyntax).
      '@typescript-eslint/consistent-type-imports': 'error',
      // Numeri e booleani nei template string sono leciti e frequenti (es. `${count} m`).
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: false },
      ],
    },
  },

  ...astro.configs.recommended,
  ...astro.configs['jsx-a11y-strict'],
  {
    name: 'palazzolo/astro',
    files: ['**/*.astro'],
    languageOptions: {
      parserOptions: {
        // astro-eslint-parser non supporta il project service: usa direttamente il tsconfig.
        projectService: false,
        project: true,
      },
    },
    rules: {
      // Equivalente Astro di innerHTML: vietato (docs/security.md §5).
      'astro/no-set-html-directive': 'error',
      // Nei template il parser non conosce i tipi degli elementi JSX restituiti da `.map()`
      // e li vede come "error type": le regole no-unsafe-* darebbero falsi positivi.
      // Regola di progetto: nei .astro solo presentazione; la logica sta in moduli .ts,
      // dove queste regole restano attive.
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
    },
  },

  {
    // I file JavaScript di configurazione non hanno tipi completi: niente regole type-checked.
    name: 'palazzolo/js-config-files',
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
  },

  ...moduleBoundaries,
  safeDom,

  eslintConfigPrettier,
);
