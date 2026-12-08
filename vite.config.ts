import { defineConfig } from 'vitest/config';

// base './' so the build works at any path. The game builds into dist/play/ and
// scripts/assemble-site.mjs puts the website (site/) around it in dist/ for GitHub Pages.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900, outDir: 'dist/play', emptyOutDir: true },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.bench.ts'], environment: 'node' },
});
