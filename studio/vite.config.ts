import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  root: resolve('studio'),
  publicDir: false,
  build: { outDir: resolve('dist/studio'), emptyOutDir: true },
  resolve: {
    alias: {
      '@/documents': resolve('studio/documents.ts'),
      '@/editing': resolve('studio/controls.tsx'),
      '@': resolve('app'),
    },
  },
});
