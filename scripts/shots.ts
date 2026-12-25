/**
 * Fabrique les images des guides et l'image de partage à partir du vrai jeu :
 * chaque leçon est jouée toute seule, avec une photo vue de dessus après chaque trajet.
 * `npm run shots`, à relancer quand le rendu ou les leçons changent. Demande Chrome.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5199 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
page.on('pageerror', (e) => console.error(e));

/** Joue la leçon jusqu'à la fin du n-ième trajet. Renvoie faux s'il n'y en a pas autant. */
const play = (p: Page, lesson: string, moves: number, mode: 'top' | 'iso', part = 1, shift = 0) => p.evaluate(({ lesson, moves, mode, part, shift }) => {
  const app = (window as any).app;
  app.manual = true;
  document.documentElement.classList.add('ready');
  document.querySelector<HTMLElement>('#ui')!.style.opacity = '0';
  app.openLesson(lesson);
  app.view.mode = mode; app.aim();
  const s = app.session, coach = s.coach, car = s.car, slot = s.scene.slot;
  let done = 0, target = 0, rolled = 0;
  for (let i = 0; i < 60 * 240 && !coach.finished && done < moves; i++) {
    const step = coach.step, at = coach.index;
    if (step.do === 'wheel') target = step.w * car.wheelMax;
    if (step.do === 'move') car.gear = step.gear;
    if (step.do === 'park') break;
    const r = coach.update();
    if (r.snapWheel !== null) { target = r.snapWheel * car.wheelMax; car.wheelDeg = target; }
    if (step.do === 'read') coach.next();
    const x = car.pose.x, z = car.pose.z;
    car.step(1 / 60, { wheelTarget: target, throttle: r.hold ? 0 : 1, brake: r.hold ? 1 : 0 }, app.world, { maxSpeed: 1.25, creep: false });
    const d = Math.hypot(car.pose.x - x, car.pose.z - z);
    s.ds = d * Math.sign(car.speed || 1);
    if (d) app.tick(0);
    if (step.do === 'move') { rolled += d; if (done === moves - 1 && part < 1 && rolled > part * 3) break; if (coach.index > at) { done++; rolled = 0; } }
  }
  if (done < moves && part === 1) return false;
  app.view.insets = { top: 0, bottom: 0, left: mode === 'iso' ? 560 : 0, right: 0 };
  app.view.span = mode === 'iso' ? { w: 9, h: 8 } : { w: 17, h: 12.5 };
  app.view.beacon.show(null);
  app.view.snap(car.pose);
  if (mode === 'top') { const a = s.scene.heading; app.view.focus = { x: slot.c.x + Math.cos(a) * shift, z: slot.c.z + Math.sin(a) * shift }; }
  app.tick(0); // durée nulle : la caméra se place sans dériver vers la voiture
  app.view.render();
  return true;
}, { lesson, moves, mode, part, shift });

/** Encode l'image courante du canvas. */
async function encode(p: Page, file: string, type: string, quality: number): Promise<void> {
  const png = (await p.screenshot()).toString('base64');
  const out = await p.evaluate(async ({ png, type, quality }) => {
    const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(img, 0, 0);
    return c.toDataURL(type, quality).split(',')[1];
  }, { png, type, quality });
  writeFileSync(file, Buffer.from(out, 'base64'));
  console.log(file, Math.round(out.length * 0.75 / 1024), 'ko');
}

mkdirSync('public/guides', { recursive: true });
await page.goto('http://localhost:5199/?test');
await page.waitForFunction('window.app && !document.querySelector("#boot")');
// Décalage du cadre le long de la rue (m), pour voir aussi la voiture avant la manœuvre.
for (const [lesson, name, shift] of [['creneau-droite', 'creneau', 2.6], ['bataille', 'bataille', 2], ['epi', 'epi', -3]] as const) {
  for (let n = 1; await play(page, lesson, n, 'top', 1, shift); n++) await encode(page, `public/guides/${name}-${n}.webp`, 'image/webp', 0.82);
}

await page.setViewportSize({ width: 1200, height: 630 });
await page.waitForTimeout(300); // redimensionner efface le canvas
await play(page, 'creneau-droite', 3, 'iso', 0.1);
await page.evaluate(() => {
  document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0 auto 0 0;width:560px;box-sizing:border-box;padding:0 40px 0 60px;background:#4a44d4;color:#fff3df;display:grid;align-content:center;gap:28px;font:500 34px/1.25 'Fredoka Variable'">
    <b style="font-size:132px;line-height:.84;font-weight:640;letter-spacing:-.025em;color:#e6f25c">Petit Créneau</b><span style="text-wrap:balance">Le jeu pour apprendre à se garer</span>
    <i style="position:absolute;top:0;bottom:0;left:559px;width:30px;background:repeating-linear-gradient(to bottom,#4a44d4 0 52px,transparent 52px 90px)"></i></div>`);
});
await encode(page, 'public/og.jpg', 'image/jpeg', 0.86);
await browser.close();
await server.close();
