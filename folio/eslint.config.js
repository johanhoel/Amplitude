// ESLint flat config (PLAN 15.1): typescript-eslint everywhere, React and react-hooks for the admin,
// and the react/no-danger allowlist of PLAN 14.2.
import { defineConfig } from 'eslint/config';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// The only admin files that may use dangerouslySetInnerHTML (PLAN 14.2): StaticInline and the site-block edit
// modules, which render @folio/shared output. Server-rendered previews go in sandboxed iframes instead.
const noDangerAllowlist = [
  'packages/admin/src/editor/rich-text/StaticInline.tsx',
  'packages/admin/src/blocks/site-title.tsx',
  'packages/admin/src/blocks/site-tagline.tsx',
  'packages/admin/src/blocks/site-logo.tsx',
  'packages/admin/src/blocks/navigation.tsx',
  'packages/admin/src/blocks/language-switcher.tsx',
  'packages/admin/src/blocks/search.tsx',
];

export default defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '.data/**',
      'coverage/**',
      '**/test-results/**',
      'playwright-report/**',
    ],
  },
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['packages/admin/**/*.{ts,tsx}'],
    extends: [react.configs.flat.recommended, react.configs.flat['jsx-runtime'], reactHooks.configs.flat.recommended],
    settings: { react: { version: '19.2' } },
    rules: {
      'react/no-danger': 'error',
      // TypeScript checks props; this rule cannot see props typed through BlockEditModule.
      'react/prop-types': 'off',
    },
  },
  {
    files: noDangerAllowlist,
    rules: { 'react/no-danger': 'off' },
  },
  {
    // @folio/shared runs in Node, the browser and plugins (PLAN 3.1): no node:* imports, no DOM.
    files: ['packages/shared/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['node:*'], message: '@folio/shared must not import Node built-ins (PLAN 3.1).' }] },
      ],
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', 'process', 'Buffer'].map(
          (name) => ({ name, message: '@folio/shared runs in Node, the browser and plugins (PLAN 3.1).' }),
        ),
      ],
    },
  },
);
