import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Dans la page du jeu, la feuille de style passe en fin de page : dans le <head>,
 * elle retarderait l'affichage de l'écran de chargement, qui a ses propres styles.
 * Précharge aussi la police, sinon le titre change de forme en route.
 */
const loaderFirst: Plugin = {
  name: 'loader-first',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle, path }) {
      const font = Object.keys(bundle ?? {}).find((f) => /fredoka-latin-wght.*\.woff2$/.test(f));
      if (!font) return html;
      let out = html.replace('</title>', `</title>\n    <link rel="preload" href="./${font}" as="font" type="font/woff2" crossorigin />`);
      if (path !== '/index.html') return out;
      const css = out.match(/\s*<link rel="stylesheet"[^>]*>/)?.[0];
      if (css) out = out.replace(css, '').replace('</body>', `${css.trim()}\n  </body>`);
      return out;
    },
  },
};

// `npm run build` : site classique dans dist/
// `npm run build:single` : une seule page HTML autonome dans dist-single/
const single = !!process.env.SINGLE;
export default defineConfig({
  test: { testTimeout: 30000 },
  base: './',
  plugins: single ? [viteSingleFile()] : [loaderFirst],
  build: {
    target: 'es2022', chunkSizeWarningLimit: 1500,
    rolldownOptions: { input: single ? 'index.html' : ['index.html', 'faire-un-creneau.html', 'se-garer-en-bataille.html', 'se-garer-en-epi.html'] },
  },
});
