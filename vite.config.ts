import { defineConfig } from 'vitest/config';

// base './' so the build works at any path (GitHub Pages serves the game under /play/).
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.bench.ts'], environment: 'node' },
});
