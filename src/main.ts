import '@fontsource-variable/fredoka';
import './ui/styles.css';
import { App } from './app.ts';

async function boot(): Promise<void> {
  // Les textures de texte (plaques, enseignes) ont besoin de la police.
  try { await document.fonts.load('600 32px "Fredoka Variable"'); } catch { /* police de secours */ }
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')!, ui = document.querySelector<HTMLElement>('#ui')!;
  try {
    const app = new App(canvas, ui), params = new URLSearchParams(location.search);
    if (params.has('test')) Object.assign(window, { app });
    app.openLesson(params.get('lecon')); // lien direct depuis les guides
    document.documentElement.classList.add('ready');
  } catch (e) {
    console.error(e);
    ui.innerHTML = '<div class="page"><header><div><h2>Le jeu ne démarre pas</h2><p>Il a besoin de la 3D (WebGL). Active l\'accélération matérielle dans les réglages du navigateur, ou essaie un autre navigateur.</p></div></header></div>';
  }
}
void boot();
