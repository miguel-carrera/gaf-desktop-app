import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const noElectron = {
  group: ['electron', 'electron/*'],
  message: 'Only apps/desktop uses Electron.',
};

export default defineConfig(
  globalIgnores([
    '**/node_modules',
    '**/out',
    '**/dist',
    '**/release',
    '**/test-results',
    'sample-workspace',
  ]),
  js.configs.recommended,
  { files: ['**/*.mjs'], languageOptions: { globals: globals.node } },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: { allowDefaultProject: ['apps/ui/vitest.config.ts'] } },
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [noElectron] }] },
  },
  {
    // The UI runs in a sandbox: it reaches Node only through window.gaf.
    files: ['apps/ui/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: '@gaf/console-core', message: 'Import from @gaf/console-core/ipc instead.' },
          ],
          patterns: [noElectron, { group: ['node:*'], message: 'The UI has no Node access.' }],
        },
      ],
    },
  },
  {
    // Stand-ins for asynchronous programs don't always have something to wait for.
    files: ['**/*.test.ts'],
    rules: { '@typescript-eslint/require-await': 'off' },
  },
  prettier,
);
