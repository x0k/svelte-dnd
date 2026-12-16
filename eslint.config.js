import path from 'node:path';

import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

export default defineConfig(
  // Display-only code samples, highlighted via ?shiki imports; not
  // part of the app or the library, so not linted/type-checked.
  { ignores: ['src/routes/snippets/**'] },
  includeIgnoreFile(gitignorePath),
  js.configs.recommended,
  ts.configs.recommended,
  svelte.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      // typescript-eslint strongly recommend that you do not use the no-undef lint rule on TypeScript projects.
      // see: https://typescript-eslint.io/troubleshooting/faqs/eslint/#i-get-errors-from-the-no-undef-rule-about-global-variables-not-being-defined-even-though-there-are-no-typescript-errors
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
        },
      ],
    },
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        extraFileExtensions: ['.svelte'],
        parser: ts.parser,
      },
    },
  },
  {
    // Override or add rule settings here, such as:
    // 'svelte/button-has-type': 'error'
    rules: {},
  },
  {
    // Plugins (including the bundled ones) must rely on the public API
    // only — if a plugin needs internals, the public API has a gap.
    files: ['src/lib/plugins/**/*.ts', 'src/lib/sortable.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/internals.*'],
              message:
                'Plugins must use the public API only; fix the API instead.',
            },
          ],
        },
      ],
    },
  },
  {
    // Helpers are published leaf subpaths (`lib/collision`, `lib/list`,
    // `lib/modifiers`): they must not depend on core modules — dependency
    // direction is core → helpers, never the reverse. Shared types live
    // in the helper layer and are imported/re-exported by core.
    files: ['src/lib/helpers/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../**'],
              message:
                'Helpers are leaf modules confined to src/lib/helpers/ and must not depend on core. Define shared types in the helper layer instead.',
            },
          ],
        },
      ],
    },
  }
);
