import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` : site classique dans dist/
// `npm run build:single` : une seule page HTML autonome dans dist-single/
const single = !!process.env.SINGLE;
export default defineConfig({
  test: { testTimeout: 30000 },
  base: './',
  plugins: single ? [viteSingleFile()] : [],
  build: {
    target: 'es2022', chunkSizeWarningLimit: 1500,
    rolldownOptions: { input: single ? 'index.html' : ['index.html', 'faire-un-creneau.html', 'se-garer-en-bataille.html', 'se-garer-en-epi.html'] },
  },
});
