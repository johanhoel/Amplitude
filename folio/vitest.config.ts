// Unit tests (PLAN 16.1, D32): one vitest run over the shared, plugin-api, server, admin (jsdom) and plugin projects.
// Workspace imports resolve to the TypeScript sources, so tests need no build step.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));
const sharedModules = 'schema|richtext|render|registry|blocks|fields|caps|i18n|lang|templates|hooks|icons|util';

export default defineConfig({
  resolve: {
    alias: [
      { find: new RegExp(`^@folio/shared/(${sharedModules})$`), replacement: `${root}packages/shared/src/$1/index.ts` },
      { find: /^@folio\/plugin-api$/, replacement: `${root}packages/plugin-api/src/index.ts` },
      { find: /^@folio\/plugin-api\/testing$/, replacement: `${root}packages/plugin-api/src/testing.ts` },
    ],
  },
  test: {
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html', 'json-summary'],
      reportsDirectory: 'coverage',
      // Code only: without an extension list the report would also hold the CSS modules and data files under src/.
      include: ['packages/*/src/**/*.{ts,tsx}', 'plugins/*/src/**/*.{ts,tsx}'],
    },
    projects: [
      {
        extends: true,
        test: { name: 'shared', environment: 'node', include: ['packages/shared/test/**/*.test.ts'] },
      },
      {
        extends: true,
        test: { name: 'plugin-api', environment: 'node', include: ['packages/plugin-api/test/**/*.test.ts'] },
      },
      {
        extends: true,
        test: { name: 'server', environment: 'node', include: ['packages/server/test/**/*.test.ts'] },
      },
      {
        extends: true,
        esbuild: { jsx: 'automatic' },
        test: { name: 'admin', environment: 'jsdom', include: ['packages/admin/test/**/*.test.{ts,tsx}'] },
      },
      {
        extends: true,
        test: { name: 'plugins', environment: 'node', include: ['plugins/*/test/**/*.test.ts'] },
      },
    ],
  },
});
