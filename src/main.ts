import '@fontsource-variable/fredoka';
import './ui/styles.css';
import { App } from './app.ts';

const frame = () => new Promise((ok) => requestAnimationFrame(ok));

async function boot(): Promise<void> {
  // Les textures de texte (plaques, enseignes) ont besoin de la police.
  try { await document.fonts.load('600 32px "Fredoka Variable"'); } catch { /* police de secours */ }
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')!, ui = document.querySelector<HTMLElement>('#ui')!, loader = document.querySelector<HTMLElement>('#boot')!;
  // La construction de la ville bloque la page : l'écran de chargement doit déjà être peint.
  await frame(); await frame();
  try {
    const app = new App(canvas, ui), params = new URLSearchParams(location.search);
    if (params.has('test')) Object.assign(window, { app });
    app.openLesson(params.get('lecon')); // lien direct depuis les guides
    // La première image compile les shaders, on ne lève le rideau qu'après.
    await frame(); await frame();
    document.documentElement.classList.add('ready');
    setTimeout(() => loader.remove(), 600);
  } catch (e) {
    console.error(e);
    // Le titre et la présentation restent : c'est aussi ce que voit un robot sans WebGL.
    ui.replaceChildren();
    loader.querySelector('.street')?.remove();
    loader.insertAdjacentHTML('beforeend', `<p role="alert">Le jeu a besoin de la 3D (WebGL), qui n'est pas disponible ici. Active l'accélération matérielle dans les réglages du navigateur, ou essaie un autre navigateur.</p>
      <p>En attendant, les guides : <a href="./faire-un-creneau">faire un créneau</a>, <a href="./se-garer-en-bataille">se garer en bataille</a>, <a href="./se-garer-en-epi">se garer en épi</a>.</p>`);
  }
}
void boot();
