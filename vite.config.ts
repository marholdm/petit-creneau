import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` : site classique dans dist/
// `npm run build:single` : une seule page HTML autonome dans dist-single/
export default defineConfig({
  test: { testTimeout: 30000 },
  base: './',
  plugins: process.env.SINGLE ? [viteSingleFile()] : [],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
