import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@kaarjoo/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@kaarjoo/adapters': path.resolve(__dirname, 'packages/adapters/src/index.ts'),
      '@kaarjoo/ats': path.resolve(__dirname, 'packages/ats/src/index.ts'),
      '@kaarjoo/engine': path.resolve(__dirname, 'packages/engine/src/index.ts'),
    },
  },
  test: {
    // GitHub's runners are several times slower than a desktop: a résumé-reading test passed here
    // in about a second and timed out at the default 5 s there (CI run of 2026-12-02). Locally the
    // default stays, so a test that becomes slow is still noticed.
    testTimeout: process.env.CI ? 30_000 : 5_000,
    hookTimeout: process.env.CI ? 60_000 : 10_000,
    exclude: [
      ...configDefaults.exclude,
      '**/target/**',
      // Agent worktrees are full repo copies; including them runs every suite twice.
      '.claude/**',
      'apps/desktop/src-tauri/resources/**',
    ],
  },
});
