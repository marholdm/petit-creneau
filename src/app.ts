import { cityLayout } from './city/layout.ts';
import { World } from './core/world.ts';
import { SPECS } from './core/car-spec.ts';
import { deg, wrap, clamp } from './core/geometry.ts';
import { ANIMALS, type AnimalId } from './render/animals.ts';
import { C, PLAYER_COLORS } from './render/palette.ts';
import { View, isoAzimuth, topAzimuth, type Frame, type Mode } from './render/view.ts';
import { LEVELS, type LevelDef } from './game/levels.ts';
import { LESSONS, type Lesson, type Step } from './game/lessons.ts';
import { Session, sketch, type Goal } from './game/session.ts';
import { persist, save } from './storage.ts';
import { sound } from './audio.ts';
import { music } from './music.ts';
import { Dash } from './ui/dash.ts';
import { h, icon } from './ui/dom.ts';

type Screen = 'home' | 'lessons' | 'levels' | 'play' | 'result' | 'settings';

export class App {
  readonly view: View;
  readonly dash = new Dash();
  session: Session;
  screen: Screen = 'home';
  private readonly world: World;
  private readonly ui: HTMLElement;
  private readonly layer = h('div', { class: 'layer' });
  private readonly hud: HTMLElement;
  private readonly portraits: Record<AnimalId, string>;
  private last = 0;
  private acc = 0;
  private pace = 1 / 60;
  private easeAt = 4000;
  private senseAt = 0;
  private spin = 0; // rotation de caméra choisie à la main
  private freeAz = 0;
  private busy = false; // passage en vue conducteur en préparation
  private readonly curtain = h('div', { class: 'curtain', role: 'status' }, h('i', { html: icon.seat }), h('b', {}, 'Tu t’installes au volant…'));
  private turning = false; // tête en train de tourner au clavier
  private toastAt = 0;
  private finishing = 0;
  private warnAt = 0;
  private blinkFor = 0; // secondes depuis que le clignotant est mis
  private blinkLit = false;
  // Éléments du HUD mis à jour en jeu.
  private title = h('div', { class: 'title' });
  private stats = h('div', { class: 'stats' });
  private bubble = h('div', { class: 'coach' });
  private toastEl = h('div', { class: 'toast', role: 'status' });
  private radarF = h('div', { class: 'radar front' });
  private radarR = h('div', { class: 'radar rear' });
  private btnView!: HTMLButtonElement;
  private btnAids!: HTMLButtonElement;
  private btnSound!: HTMLButtonElement;
  private homeMusic: HTMLButtonElement | null = null;
  private btnMusic!: HTMLButtonElement;
  /** Désactive la boucle automatique (tests). */
  manual = false;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.ui = ui;
    const city = cityLayout();
    this.world = new World(city.obstacles, city.road);
    this.view = new View(canvas);
    this.portraits = this.view.portraits();
    this.view.setPlayer(SPECS[save.settings.tyres], this.colorHex, save.animal);
    this.session = new Session({ kind: 'level', def: LEVELS[1] }, save.settings.tyres, this.world);
    this.hud = this.buildHud();
    ui.append(this.hud, this.layer, this.toastEl, this.curtain);
    this.dash.onKey = (k) => this.key(k);
    this.dash.onGear = (g) => { if (g === 'P') this.parkPressed(); };
    this.dash.onBlink = (side) => { this.session.signal(side); this.blinkFor = 0; this.blinkLit = false; };
    this.bindCamera(canvas);
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('pointerdown', () => sound.wake(), { capture: true });
    window.addEventListener('keydown', () => sound.wake(), { capture: true });
    document.addEventListener('visibilitychange', () => { this.last = 0; this.dash.release(); music.apply(); });
    this.home();
    this.resize();
    requestAnimationFrame((t) => this.loop(t));
  }
  private get colorHex(): string { return PLAYER_COLORS.find((c) => c.id === save.color)?.hex ?? PLAYER_COLORS[0].hex; }
  private get coachAnimal(): AnimalId { return save.animal === 'chouette' ? 'nounours' : 'chouette'; }

  // ————— Écrans —————

  private show(screen: Screen, ...content: HTMLElement[]): void {
    this.screen = screen;
    this.ui.dataset.screen = screen;
    this.layer.replaceChildren(...content);
    this.layer.scrollTop = 0;
    this.dash.enabled = screen === 'play' && !this.session.pilot;
    this.hud.toggleAttribute('inert', screen !== 'play');
    this.layout();
  }

  home(): void {
    this.session = new Session({ kind: 'level', def: LEVELS[1] }, save.settings.tyres, this.world);
    // Voiture garée devant la maison, conducteur à côté.
    const s = this.session.slot!;
    this.session.car.reset({ x: s.c.x - Math.cos(s.theta) * 1.35, z: s.c.z - Math.sin(s.theta) * 1.35, theta: s.theta });
    this.view.mode = 'menu';
    this.view.setLevel(this.session.parked, null);
    this.standee();
    this.view.azimuth = s.theta + 0.62 - Math.PI * 0.32;
    this.view.zoom = 1;
    this.view.snap(this.session.car.pose);
    const total = Object.values(save.stars).reduce((a, b) => a + b, 0);
    const learnt = LESSONS.filter((l) => save.lessons[l.id]).length;
    const names = h('p', { class: 'who' });
    const say = () => { const a = ANIMALS.find((q) => q.id === save.animal)!; names.replaceChildren(h('b', {}, a.name), ` ${a.line}`); };
    say();
    const animals = h('div', { class: 'animals', role: 'radiogroup', 'aria-label': 'Conducteur' }, ...ANIMALS.map((a) => {
      const b = h('button', { type: 'button', class: 'face', role: 'radio', 'aria-label': a.name, 'aria-checked': String(a.id === save.animal), onclick: () => {
        save.animal = a.id; persist(); sound.click(); say();
        animals.querySelectorAll('.face').forEach((q) => q.setAttribute('aria-checked', String(q === b)));
        this.view.setPlayer(SPECS[save.settings.tyres], this.colorHex, a.id); this.standee(); this.view.joy = 0.5;
      } }, h('img', { src: this.portraits[a.id], alt: '', draggable: 'false' }));
      return b;
    }));
    const colors = h('div', { class: 'colors', role: 'radiogroup', 'aria-label': 'Couleur de la voiture' }, ...PLAYER_COLORS.map((c) => {
      const b = h('button', { type: 'button', class: 'dot', role: 'radio', 'aria-label': c.name, 'aria-checked': String(c.id === save.color), style: `--c:${c.hex}`, onclick: () => {
        save.color = c.id; persist(); sound.click(); this.view.car.setColor(c.hex);
        colors.querySelectorAll('.dot').forEach((q) => q.setAttribute('aria-checked', String(q === b)));
      } });
      return b;
    }));
    const go = (cls: string, name: string, sub: string, fn: () => void) => h('button', { type: 'button', class: `mode ${cls}`, onclick: () => { sound.click(); fn(); } }, h('b', {}, name), h('span', {}, sub));
    this.homeMusic = h('button', { type: 'button', class: 'round cog note', onclick: () => { sound.click(); this.toggleMusic(); } });
    this.syncButtons();
    this.show('home', h('div', { class: 'home' }, this.homeMusic,
      h('div', { class: 'brand' }, h('h1', {}, 'Petit Créneau'), h('p', {}, "Apprends à faire un créneau dans les rues de Mende, avec les vraies cotes d'une Yaris hybride.")),
      h('nav', { class: 'modes' },
        go('a', 'Leçons', learnt ? `${learnt} sur ${LESSONS.length} faites` : 'Commence ici', () => this.lessons()),
        go('b', 'Niveaux', total ? `${total} étoiles sur ${LEVELS.length * 3}` : `${LEVELS.length} places à prendre`, () => this.levels()),
        go('c', 'Balade', 'Roule et gare-toi où tu veux', () => this.start({ kind: 'free' }))),
      h('div', { class: 'garage' }, animals, names, colors),
      h('p', { class: 'guides' }, 'À lire : ', h('a', { href: './faire-un-creneau' }, 'le créneau'), ', ', h('a', { href: './se-garer-en-bataille' }, 'la bataille'), ', ', h('a', { href: './se-garer-en-epi' }, "l'épi")),
      h('button', { type: 'button', class: 'round cog', 'aria-label': 'Réglages', html: icon.gear, onclick: () => { sound.click(); this.settings(() => this.home()); } }),
    ));
  }
  private standee(): void {
    const s = this.session.slot!, k = s.theta, side = -s.kerbSide;
    const at = { x: s.c.x + Math.cos(k) * 1.1 - Math.sin(k) * 1.75 * side, z: s.c.z + Math.sin(k) * 1.1 + Math.cos(k) * 1.75 * side };
    this.view.setStandee(save.animal, at, this.view.azimuth || k);
    this.view.standeeFaces = true;
  }

  private page(name: string, intro: string, ...body: HTMLElement[]): HTMLElement {
    return h('div', { class: 'page' }, h('header', {}, h('button', { type: 'button', class: 'round', 'aria-label': 'Retour', html: icon.back, onclick: () => { sound.click(); this.home(); } }), h('div', {}, h('h2', {}, name), h('p', {}, intro))), ...body);
  }
  lessons(): void {
    this.show('lessons', this.page('Leçons', 'La monitrice te guide et freine pour toi. Fais-les dans l\'ordre la première fois.',
      h('ol', { class: 'lessons' }, ...LESSONS.map((l, i) => h('li', {}, h('button', { type: 'button', class: save.lessons[l.id] ? 'done' : '', onclick: () => this.start({ kind: 'lesson', lesson: l }) },
        h('span', { class: 'num', html: save.lessons[l.id] ? icon.check : String(i + 1) }), h('span', { class: 'txt' }, h('b', {}, l.title), h('small', {}, l.sub))))))));
  }
  /** Ouvre une leçon par son identifiant (`?lecon=creneau-droite`). */
  openLesson(id: string | null): void {
    const lesson = LESSONS.find((l) => l.id === id);
    if (lesson) this.start({ kind: 'lesson', lesson });
  }
  private stars(n: number, cls = 'stars'): HTMLElement { return h('span', { class: cls, 'aria-label': `${n} étoile${n > 1 ? 's' : ''} sur 3` }, ...[0, 1, 2].map((i) => h('i', { class: i < n ? 'on' : '', html: icon.star }))); }
  levels(): void {
    const card = (l: LevelDef) => h('button', { type: 'button', class: 'card', onclick: () => this.start({ kind: 'level', def: l }) },
      h('span', { class: 'plan', html: sketch(l, this.colorHex) }, ),
      h('span', { class: 'txt' }, h('b', {}, l.title), h('small', {}, l.gap ? `${l.place}, ${l.gap.toFixed(2).replace('.', ',')}\u00a0m` : l.place)), this.stars(save.stars[l.id] ?? 0));
    this.show('levels', this.page('Niveaux', "La Yaris mesure 3,95 m. Tout est ouvert, commence où tu veux.",
      h('h3', {}, 'Créneaux'), h('div', { class: 'cards' }, ...LEVELS.filter((l) => l.group === 'creneau').map(card)),
      h('h3', {}, 'Épi et bataille'), h('div', { class: 'cards' }, ...LEVELS.filter((l) => l.group === 'autres').map(card))));
  }

  settings(back: () => void): void {
    const st = save.settings;
    const toggle = (name: string, sub: string, get: () => boolean, set: (v: boolean) => void) => {
      const b = h('button', { type: 'button', class: 'opt', role: 'switch', 'aria-checked': String(get()), onclick: () => { set(!get()); persist(); b.setAttribute('aria-checked', String(get())); sound.apply(); sound.click(); this.syncButtons(); } }, h('span', { class: 'txt' }, h('b', {}, name), h('small', {}, sub)), h('i', { class: 'sw' }));
      return b;
    };
    const tyres = h('div', { class: 'opt seg' }, h('span', { class: 'txt' }, h('b', {}, 'Tes pneus'), h('small', {}, "C'est écrit sur le flanc. Avec des 16 pouces, la Yaris braque un peu moins court.")),
      h('div', { class: 'segs', role: 'radiogroup', 'aria-label': 'Tes pneus' }, ...(['15', '16'] as const).map((k) => { const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(st.tyres === k), onclick: () => { st.tyres = k; persist(); sound.click(); b.parentElement!.querySelectorAll('button').forEach((q) => q.setAttribute('aria-checked', String(q === b))); this.view.setPlayer(SPECS[k], this.colorHex, save.animal); } }, k === '15' ? '175/65 R15' : '195/50 R16'); return b; })));
    this.show('settings', h('div', { class: 'page' }, h('header', {}, h('button', { type: 'button', class: 'round', 'aria-label': 'Retour', html: icon.back, onclick: () => { sound.click(); back(); } }), h('div', {}, h('h2', {}, 'Réglages'))),
      h('div', { class: 'opts' },
        toggle('Rampage', "La voiture avance toute seule dès qu'on lâche le frein, comme la vraie. Il faut alors doser au frein.", () => st.creep, (x) => { st.creep = x; }),
        toggle('Radar de recul', 'Bips et distances aux obstacles.', () => st.radar, (x) => { st.radar = x; }),
        toggle('Trajectoire', 'Montre où vont passer les roues.', () => st.aids.path, (x) => { st.aids.path = x; }),
        toggle('Traces au sol', 'Garde le chemin déjà parcouru.', () => st.aids.traces, (x) => { st.aids.traces = x; }),
        toggle('Point de rotation', 'Le point autour duquel tourne la voiture.', () => st.aids.pivot, (x) => { st.aids.pivot = x; }),
        toggle('Musique', 'Une petite boucle tranquille.', () => st.music, (x) => { st.music = x; music.apply(); }),
        toggle('Bruitages', 'Bips, chocs et petits bruits.', () => st.sound, (x) => { st.sound = x; }),
        tyres),
      h('p', { class: 'fine' }, 'Cotes de la voiture : fiche technique Toyota de la Yaris 3 (2017). Longueur 3,95 m, largeur 1,695 m sans les rétros, empattement 2,51 m, diamètre de braquage 9,6 m avec des pneus de 15 pouces. Les rétros ne comptent pas dans les chocs.')));
  }

  // ————— Partie —————

  start(goal: Goal): void {
    sound.wake(); sound.click();
    this.session = new Session(goal, save.settings.tyres, this.world);
    const s = this.session;
    this.finishing = 0; this.spin = 0; this.view.cabin.look = 0;
    this.dash.reset('P', s.car.wheelMax);
    this.view.setStandee(null);
    if (this.view.mode === 'menu') this.view.mode = 'iso';
    this.view.setLevel(s.parked, s.slot, s.scene.noseIn);
    this.view.setCones(goal.kind === 'lesson' ? s.scene.obstacles.filter((o) => o.tag === 'cône').map((o) => o.poly) : []);
    this.view.axis = goal.kind === 'free' ? null : s.scene.heading;
    this.freeAz = s.scene.heading;
    this.view.zoom = 1;
    this.view.beacon.show(null);
    this.aim();
    this.show('play');
    this.view.snap(s.car.pose);
    const [name, sub] = goal.kind === 'level' ? [goal.def.title, goal.def.place] : goal.kind === 'lesson' ? [goal.lesson.title, 'Leçon'] : ['Balade', 'Mende'];
    this.title.replaceChildren(h('b', {}, name), h('small', {}, sub));
    this.bubble.replaceChildren();
    if (goal.kind === 'level') this.speak(goal.def.hint, null, null);
    else if (goal.kind === 'free') this.speak('Cherche une place libre, mets ton clignotant et gare-toi : derrière, on te laissera la place. Passe en P quand tu es dedans, je te dirai ce que ça vaut.', null, null);
    else this.coachSay();
    this.syncButtons();
    this.layout();
  }
  restart(): void { this.start(this.session.goal); }
  demo(): void {
    const g = this.session.goal; if (g.kind !== 'level') return;
    this.start(g); this.session.startDemo(); this.dash.enabled = false;
    this.ui.dataset.demo = '1';
    this.demoSay();
  }
  private stopDemo(): void { delete this.ui.dataset.demo; this.start(this.session.goal); }

  private aim(): void {
    const s = this.session, top = this.view.mode === 'top', free = s.goal.kind === 'free', base = free ? this.freeAz : s.scene.heading;
    this.view.azimuth = (top ? topAzimuth(base) : isoAzimuth(base, s.scene.side)) + this.spin;
  }

  private speak(text: string, real: string | null, action: HTMLElement | null, steps?: [number, number]): void {
    this.bubble.replaceChildren(
      h('img', { src: this.portraits[this.session.goal.kind === 'free' ? save.animal : this.coachAnimal], alt: '', draggable: 'false' }),
      h('div', { class: 'say' }, h('p', {}, text), real ? h('p', { class: 'real' }, h('b', {}, 'En vrai : '), real) : null, h('p', { class: 'warn', role: 'status' }), action,
        steps ? h('div', { class: 'dots', 'aria-label': `Étape ${steps[0] + 1} sur ${steps[1]}` }, ...Array.from({ length: steps[1] }, (_, i) => h('i', { class: i < steps[0] ? 'ok' : i === steps[0] ? 'now' : '' }))) : null),
    );
    if (this.session.goal.kind !== 'lesson' && !this.session.pilot) this.bubble.append(h('button', { type: 'button', class: 'shut', 'aria-label': 'Fermer', html: icon.cross, onclick: () => { this.bubble.replaceChildren(); this.layout(); } }));
    this.bubble.classList.remove('pop', 'bye'); void this.bubble.offsetWidth; this.bubble.classList.add('pop');
    this.layout();
  }
  private coachSay(): void {
    const c = this.session.coach!, s = c.step;
    if (!s) return;
    const last = c.index === c.steps.length - 1;
    const btn = s.do === 'read' ? h('button', { type: 'button', class: 'cta', onclick: () => { sound.click(); c.next(); if (c.finished) this.lessonDone(); else this.coachSay(); } }, last ? 'Terminer la leçon' : 'Continuer') : null;
    this.speak(s.say, s.real ?? null, btn, [c.index, c.steps.length]);
    this.view.beacon.show(s.do === 'move' && s.mark ? s.mark(c.ctx()) : null);
  }
  private demoSay(): void {
    const p = this.session.pilot!, m = p.current;
    const stop = h('button', { type: 'button', class: 'cta', onclick: () => this.stopDemo() }, 'À moi de jouer');
    if (!m) { this.speak('Et voilà. À toi !', null, stop); return; }
    const w = m.w > 0.98 ? 'Volant à fond à droite' : m.w < -0.98 ? 'Volant à fond à gauche' : 'Volant droit';
    const D = Math.abs(m.d), len = D < 1 ? `${Math.round(D * 100)} cm` : `${D.toFixed(1).replace('.', ',')} m`;
    this.speak(`${w}, puis ${m.d < 0 ? 'recule' : 'avance'} de ${len}.`, null, stop, [p.index, p.moves.length]);
  }
  toast(text: string, good = false): void { this.toastEl.textContent = text; this.toastEl.className = `toast on${good ? ' good' : ''}`; this.toastAt = performance.now() + 3200; }

  /** Levier sur P : c'est comme ça qu'on valide. */
  private parkPressed(): void {
    const s = this.session;
    if (this.screen !== 'play' || s.pilot || this.finishing) return;
    s.sense();
    if (s.coach) return; // la leçon gère sa fin
    if (s.goal.kind === 'free') {
      if (!s.slot || !s.report?.inside) { if (s.report?.almost) this.toast(s.whyNot()); return; }
      const r = s.report, sc = s.result()!;
      this.toast(s.slot.kind === 'parallel' ? `Garée ! ${Math.round(Math.max(r.kerbFront, r.kerbRear) * 100)} cm du trottoir, ${s.moves || 1} coup${s.moves > 1 ? 's' : ''}.` : `Garée ! ${r.angle.toFixed(1).replace('.', ',')}° d'écart, ${s.moves || 1} coup${s.moves > 1 ? 's' : ''}.`, true);
      this.celebrate(sc.stars); s.take(s.slot); s.freed();
      return;
    }
    if (!s.report?.inside) { if (s.moves > 0 || s.car.odometer > 3) this.toast(s.whyNot()); return; }
    this.finishing = performance.now() + 650;
    this.celebrate(s.result()!.stars);
  }
  private celebrate(n: number): void {
    const c = this.session.car.centre;
    this.view.burst(c, 1.6, [C.lime, C.pink, C.orange, C.mint, '#ffffff'], 14 + n * 14, 2.6 + n * 0.6);
    this.view.joy = 1; sound.win();
  }
  private result(): void {
    const s = this.session, sc = s.result()!;
    const g = s.goal as { kind: 'level'; def: LevelDef };
    const best = save.stars[g.def.id] ?? 0;
    if (sc.stars > best) { save.stars[g.def.id] = sc.stars; persist(); }
    const i = LEVELS.indexOf(g.def), next = LEVELS[i + 1];
    const head = ['Presque !', 'Garée !', 'Bien garée !', 'Parfait !'][sc.stars];
    const stars = this.stars(0, 'stars big');
    this.show('result', h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Résultat' }, stars, h('h2', {}, head),
      h('ul', { class: 'crit' }, ...sc.criteria.map((c) => h('li', { class: c.ok ? 'ok' : 'no' }, h('i', { html: c.ok ? icon.check : icon.cross }), h('span', {}, h('b', {}, c.label), h('small', {}, c.value))))),
      h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: () => this.restart() }, 'Rejouer'), h('button', { type: 'button', class: 'btn', onclick: () => this.demo() }, 'Voir la démo'),
        next ? h('button', { type: 'button', class: 'btn main', onclick: () => this.start({ kind: 'level', def: next }) }, 'Niveau suivant') : h('button', { type: 'button', class: 'btn main', onclick: () => this.levels() }, 'Tous les niveaux')),
      h('button', { type: 'button', class: 'link', onclick: () => this.levels() }, 'Choisir un autre niveau')));
    stars.querySelectorAll('i').forEach((el, k) => { if (k < sc.stars) setTimeout(() => { el.classList.add('on', 'pop'); sound.star(k); }, 260 + k * 240); });
  }
  private lessonDone(): void {
    const g = this.session.goal as { kind: 'lesson'; lesson: Lesson };
    save.lessons[g.lesson.id] = true; persist();
    this.celebrate(3);
    const next = LESSONS[LESSONS.indexOf(g.lesson) + 1];
    const s = this.session; s.sense();
    const sc = s.slot ? s.result() : null;
    this.show('result', h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Leçon terminée' }, h('img', { class: 'face-big', src: this.portraits[this.coachAnimal], alt: '' }), h('h2', {}, 'Leçon terminée'),
      sc ? h('ul', { class: 'crit' }, ...sc.criteria.slice(0, 2).map((c) => h('li', { class: c.ok ? 'ok' : 'no' }, h('i', { html: c.ok ? icon.check : icon.cross }), h('span', {}, h('b', {}, c.label), h('small', {}, c.value))))) : h('p', { class: 'lead' }, next ? `La suite : « ${next.title} ».` : 'Tu connais tout. Il ne reste qu\'à pratiquer.'),
      h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: () => this.restart() }, 'Refaire'), next ? h('button', { type: 'button', class: 'btn main', onclick: () => this.start({ kind: 'lesson', lesson: next }) }, 'Leçon suivante') : h('button', { type: 'button', class: 'btn main', onclick: () => this.levels() }, 'Passer aux niveaux')),
      h('button', { type: 'button', class: 'link', onclick: () => this.lessons() }, 'Toutes les leçons')));
  }

  // ————— HUD —————

  private buildHud(): HTMLElement {
    const round = (cls: string, label: string, svg: string, fn: () => void) => h('button', { type: 'button', class: `round ${cls}`, 'aria-label': label, title: label, html: svg, onclick: () => { sound.click(); fn(); } });
    this.btnView = round('view', 'Vue de dessus', icon.top, () => this.toggleView());
    this.btnAids = round('aids', 'Aides au sol', icon.aids, () => this.cycleAids());
    this.btnSound = round('snd', 'Bruitages', icon.sound, () => { save.settings.sound = !save.settings.sound; persist(); sound.apply(); this.syncButtons(); });
    this.btnMusic = round('mus', 'Musique', icon.music, () => this.toggleMusic());
    this.dash.el.append(this.stats);
    return h('div', { class: 'hud' },
      h('div', { class: 'bar' }, round('', 'Quitter', icon.back, () => this.quit()), this.title, h('div', { class: 'tools' }, round('', 'Recommencer', icon.restart, () => this.restart()), this.btnView, round('rot', 'Tourner la caméra', icon.turn, () => this.rotate()), this.btnAids, this.btnSound, this.btnMusic)),
      this.bubble, this.radarF, this.radarR, this.dash.el,
      h('div', { class: 'keys', 'aria-hidden': 'true' }, ...[['← →', 'volant'], ['↑ ↓', 'avancer, reculer'], ['Espace', 'frein'], ['C', 'volant droit'], ['1 2', 'clignotants'], ['P', 'parking'], ['V', 'changer de vue']].flatMap(([k, t]) => [h('kbd', {}, k), h('span', {}, t)])),
    );
  }
  private quit(): void { delete this.ui.dataset.demo; const k = this.session.goal.kind; if (k === 'level') this.levels(); else if (k === 'lesson') this.lessons(); else this.home(); }
  /** Premier passage au volant : un rideau le temps que tout soit prêt. */
  private async enter(): Promise<void> {
    const frame = () => new Promise((ok) => requestAnimationFrame(ok));
    this.busy = true; this.dash.release(); this.curtain.classList.add('on');
    const shown = new Promise((ok) => setTimeout(ok, 650));
    try {
      await frame(); await frame();
      await this.view.warm();
      this.setView('cabin');
      for (let i = 0; i < 4; i++) { this.tick(0); this.view.render(); await frame(); }
      await shown;
    } finally { this.last = 0; this.busy = false; this.curtain.classList.remove('on'); }
  }
  toggleView(): void {
    if (this.busy) return;
    const next = { iso: 'top', top: 'cabin', cabin: 'iso', menu: 'iso' } as const;
    const to = next[this.view.mode];
    if (to === 'cabin' && !this.view.cabin.ready && !this.manual) void this.enter(); else this.setView(to);
  }
  private setView(mode: Mode): void {
    if (mode === 'cabin') this.view.cabin.ready = true;
    this.view.mode = mode; this.spin = 0; this.view.cabin.look = 0; this.aim(); this.syncButtons(); this.layout();
    if (this.view.mode === 'cabin') this.toast(matchMedia('(hover: hover)').matches ? `Tourne la tête avec ${this.dash.lookKey} et E, ou en glissant` : 'Glisse pour tourner la tête');
  }
  /** Tourne la caméra ; au volant : regarde derrière, ou revient devant si la tête est tournée. */
  private rotate(): void {
    if (this.view.mode === 'cabin') { const c = this.view.cabin; c.look = c.look ? 0 : 2.75; return; }
    this.spin += Math.PI / 4; this.aim();
  }
  /** La tête reste où on la laisse, sauf presque droite : elle se recale devant. */
  private settle(): void { const c = this.view.cabin; if (Math.abs(c.look) < 0.12) c.look = 0; }
  private turnHead(dt: number): void {
    const d = this.view.mode === 'cabin' ? this.dash.look : 0, c = this.view.cabin;
    if (d) c.look = clamp(c.look + d * dt * 1.5, -2.75, 2.75); else if (this.turning) this.settle();
    this.turning = d !== 0;
  }
  private cycleAids(): void {
    // Tout, trajectoire seule, rien.
    const a = save.settings.aids;
    if (a.path && a.traces) { a.traces = false; this.toast('Aides : trajectoire seulement'); }
    else if (a.path) { a.path = false; a.pivot = false; this.toast('Aides coupées'); }
    else { a.path = a.traces = true; this.toast('Aides : trajectoire et traces'); }
    persist(); this.view.aids.redraw(a.traces); this.syncButtons();
  }
  private toggleMusic(): void { save.settings.music = !save.settings.music; persist(); music.apply(); this.syncButtons(); }
  private syncButtons(): void {
    for (const b of [this.btnMusic, this.homeMusic]) if (b) { b.innerHTML = save.settings.music ? icon.music : icon.musicOff; b.title = save.settings.music ? 'Couper la musique' : 'Mettre la musique'; b.setAttribute('aria-label', b.title); }
    const mode = this.view.mode;
    this.ui.dataset.view = mode;
    this.btnView.innerHTML = mode === 'top' ? icon.seat : mode === 'cabin' ? icon.iso : icon.top; this.btnView.title = mode === 'top' ? 'Vue conducteur' : mode === 'cabin' ? 'Vue isométrique' : 'Vue de dessus'; this.btnView.setAttribute('aria-label', this.btnView.title);
    this.btnAids.classList.toggle('off', !save.settings.aids.path);
    this.btnSound.innerHTML = save.settings.sound ? icon.sound : icon.mute;
  }
  private key(k: string): void {
    if (this.busy) return;
    if (k === 'Escape') { if (this.screen === 'play') this.quit(); else if (this.screen !== 'home') this.home(); }
    if (this.screen !== 'play') return;
    if (k === 'v') this.toggleView();
    else if (k === 'g') this.cycleAids();
    else if (k === 'm') this.toggleMusic();
    else if (k === 't') this.rotate();
    else if (k === 'Enter') { const b = this.bubble.querySelector<HTMLButtonElement>('.cta'); b?.click(); }
    else if (k === 'Backspace') this.restart();
  }

  private bindCamera(c: HTMLCanvasElement): void {
    const pts = new Map<number, { x: number; y: number }>();
    let gap = 0;
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); gap = 0; });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p || this.screen !== 'play') return;
      const dx = e.clientX - p.x; p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 1 && this.view.mode === 'cabin') this.view.cabin.look = clamp(this.view.cabin.look - dx * 0.0075, -2.75, 2.75);
      else if (pts.size === 1) { this.spin -= dx * 0.0055; this.aim(); }
      else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (gap) this.view.zoom = clamp(this.view.zoom * (d / gap), 0.45, 2.2); gap = d; }
    });
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); gap = 0; if (this.view.mode === 'cabin' && !pts.size) this.settle(); };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { if (this.screen !== 'play') return; e.preventDefault(); this.view.zoom = clamp(this.view.zoom * Math.exp(-e.deltaY * 0.0014), 0.45, 2.2); }, { passive: false });
  }

  resize(): void {
    this.view.resize(window.innerWidth, window.innerHeight);
    this.layout();
  }
  /** Réserve la place des panneaux pour centrer la voiture dans la zone visible. */
  private layout(): void {
    const W = window.innerWidth, H = window.innerHeight, low = H < 480 && W > H;
    const i = { top: 0, bottom: 0, left: 0, right: 0 };
    if (this.screen === 'play') {
      const b = this.bubble.childElementCount ? this.bubble.getBoundingClientRect() : null;
      i.top = low ? 50 : 70;
      if (b && (low || W < 900)) i.top = Math.max(i.top, b.bottom + 4);
      if (low) { i.left = 190; const c = this.view.mode === 'cabin'; i.right = c ? 268 : 200; i.bottom = c ? 46 : 6; } else i.bottom = Math.max(0, H - this.dash.el.getBoundingClientRect().top) + 8;
    } else if (this.screen === 'home') {
      if (low) i.left = W * 0.56; else if (W > 820) i.left = Math.min(W * 0.42, 560); else { i.top = H * 0.2; i.bottom = H * 0.46; }
    } else if (this.screen === 'result') { if (W > 820 || low) i.right = 420; else i.bottom = H * 0.5; }
    this.view.insets = i;
    this.view.span = this.screen === 'home' ? { w: 8.2, h: 6.2 } : W < 700 ? { w: 12.5, h: 12.5 } : { w: 16, h: 13 };
  }

  // ————— Boucle —————

  private loop(t: number): void {
    requestAnimationFrame((q) => this.loop(q));
    if (this.manual || this.busy) return;
    const real = this.last ? (t - this.last) / 1000 : 1 / 60, dt = Math.min(0.05, real);
    this.last = t;
    if (real < 0.4) this.pace += (real - this.pace) * 0.03;
    if (this.pace > 0.042 && t > this.easeAt) { this.easeAt = t + 2500; if (this.view.degrade()) this.pace = 0.02; }
    this.tick(dt, t);
    this.view.render();
  }

  tick(dt: number, now = performance.now()): void {
    const s = this.session, st = save.settings;
    let braking = false;
    if (this.screen === 'play' || this.screen === 'home' || this.screen === 'result') { s.live(dt); this.view.city.life = s.life; }
    if (this.screen === 'play') {
      this.acc += dt; this.turnHead(dt);
      const STEP = 1 / 120;
      while (this.acc >= STEP) { this.acc -= STEP; braking = this.simulate(STEP); if (this.screen !== 'play') break; }
      if (now > this.senseAt) { this.senseAt = now + 60; s.sense(); this.paintSenses(); }
      if (this.finishing && now > this.finishing) { this.finishing = 0; this.result(); }
      if (st.radar && Math.abs(s.car.speed) > 0.03 && !s.pilot) sound.radar(s.car.gear === 'R' ? s.radar.rear : s.radar.front);
    }
    if (this.toastAt && now > this.toastAt) { this.toastAt = 0; this.toastEl.classList.remove('on'); }

    if (this.screen === 'play' && s.goal.kind === 'free' && s.car.gear === 'D' && s.car.speed > 0.8) {
      this.freeAz += wrap(s.car.pose.theta - this.freeAz) * Math.min(1, dt * 0.9); this.aim();
    }
    if (this.screen === 'home') this.view.azimuth += Math.sin(now / 5200) * dt * 0.012;

    const step = s.coach?.step ?? null, aids = { ...st.aids };
    if (s.goal.kind === 'lesson') { aids.path = aids.traces = true; if (s.goal.lesson.pivot) aids.pivot = true; }
    if (this.screen === 'home' || this.screen === 'settings') aids.path = aids.traces = aids.pivot = false;
    const f: Frame = { pose: s.car.pose, steer: s.car.steer, wheel: s.car.wheelDeg, kmh: s.car.speed * 3.6, ds: s.ds, gear: s.car.gear, accel: s.accel, braking, kerbs: s.car.onKerb, aids, good: !!s.report?.inside, blink: 0 };
    s.ds = 0;
    this.blink(dt); f.blink = this.blinkLit ? s.blink : 0;
    this.view.update(dt, f);
    if (this.screen === 'play') this.dash.paint(s.car, this.glow(step), this.dash.input);
  }

  /** Bat la mesure du clignotant, environ 85 fois par minute. */
  private blink(dt: number): void {
    const s = this.session, lit = this.screen === 'play' && s.blink !== 0 && this.blinkFor % 0.7 < 0.35;
    this.blinkFor = s.blink ? this.blinkFor + dt : 0;
    if (lit !== this.blinkLit && this.screen === 'play') sound.blink(lit);
    this.blinkLit = lit;
    this.dash.paintBlink(s.blink, lit);
  }

  private simulate(dt: number): boolean {
    const s = this.session;
    let hold = !!this.finishing;
    if (s.coach) {
      const before = s.coach.step, r = s.coach.update();
      hold = hold || r.hold;
      if (r.snapWheel !== null) this.dash.input.wheelTarget = r.snapWheel * s.car.wheelMax;
      if (r.advanced) {
        if (before?.do === 'park') { this.lessonDone(); return true; }
        sound.step();
        if (s.coach.finished) { this.lessonDone(); return true; }
        this.coachSay();
      }
      const w = this.bubble.querySelector('.warn');
      if (w) {
        const text = this.dash.pushing && r.warn ? r.warn : this.dash.pushing && before?.do === 'wheel' ? "D'abord le volant, à l'arrêt." : '';
        if (text) { this.warnAt = performance.now() + 1600; if (w.textContent !== text) w.textContent = text; } else if (w.textContent && performance.now() > this.warnAt) w.textContent = '';
      }
    }
    const input = this.dash.tick(dt, s.car, hold);
    if (!s.coach && !s.pilot) {
      if (this.dash.pushing && (s.car.gear === 'P' || s.car.gear === 'N') && !this.toastAt && !this.finishing) this.toast('Mets le levier sur D pour avancer, sur R pour reculer.');
      // Le conseil de départ s'efface une fois qu'on roule.
      if (s.car.odometer > 2.5 && this.bubble.childElementCount && !this.bubble.classList.contains('bye')) { this.bubble.classList.add('bye'); setTimeout(() => { if (this.bubble.classList.contains('bye')) { this.bubble.replaceChildren(); this.layout(); } }, 260); }
    }
    const idx = s.pilot?.index;
    const ev = s.step(dt, input, save.settings.creep);
    if (s.pilot && s.pilot.index !== idx) { this.demoSay(); if (s.pilot.phase === 'done') this.view.joy = 1; }
    for (const e of ev) {
      if (e.type === 'bump') {
        this.view.burst(e.at, 0.8, ['#ffffff', C.lime, C.pink], 9, 2); sound.bump(); navigator.vibrate?.(60);
        this.toast(e.tag === 'voiture' ? 'Boum, une voiture' : `Boum, ${e.tag === 'maison' ? 'une maison' : e.tag === 'arbre' ? 'un arbre' : e.tag === 'potelet' ? 'un potelet' : e.tag === 'lampadaire' ? 'un lampadaire' : e.tag === 'cône' ? 'un cône' : e.tag === 'passant' ? 'un passant (il va bien)' : e.tag === 'cathédrale' ? 'la cathédrale' : 'un obstacle'}`);
      } else { sound.kerb(); navigator.vibrate?.(30); if (s.goal.kind !== 'free') this.toast('Tu touches le trottoir'); }
    }
    return input.brake > 0 || (Math.abs(s.car.speed) > 0.05 && input.throttle === 0);
  }

  private glow(s: Step | null): 'left' | 'right' | 'centre' | 'P' | 'R' | 'D' | 'gas' | null {
    const c = this.session;
    if (s?.do === 'wheel') return s.w < 0 ? 'left' : s.w > 0 ? 'right' : 'centre';
    if (s?.do === 'move') return c.car.gear !== s.gear ? s.gear : Math.abs(c.car.speed) < 0.02 ? 'gas' : null;
    if (s?.do === 'park') return 'P';
    if (!c.coach && !c.pilot && c.report?.inside && Math.abs(c.car.speed) < 0.03 && c.car.gear !== 'P') return 'P';
    return null;
  }

  private paintSenses(): void {
    const s = this.session, g = s.goal, chips: string[] = [];
    if (g.kind === 'level' && !s.pilot) chips.push(`<span><b>${s.moves}</b> coup${s.moves > 1 ? 's' : ''}</span>`);
    if (g.kind !== 'lesson' && !s.pilot && s.bumps) chips.push(`<span class="bad"><b>${s.bumps}</b> choc${s.bumps > 1 ? 's' : ''}</span>`);
    if (g.kind === 'level' && s.kerbs) chips.push(`<span class="bad">Trottoir touché</span>`);
    if (!s.coach && !s.pilot && s.report?.inside && Math.abs(s.car.speed) < 0.03) chips.push('<span class="go">Passe en P pour valider</span>');
    const html = chips.join('');
    if (this.stats.innerHTML !== html) this.stats.innerHTML = html;
    // Distances affichées au bout de la voiture.
    const u = { x: Math.cos(s.car.pose.theta), z: Math.sin(s.car.pose.theta) }, c = s.car.centre;
    const put = (el: HTMLElement, d: number, k: number) => {
      const on = save.settings.radar && d < 1.2;
      el.classList.toggle('on', on);
      if (!on) return;
      el.textContent = d < 0.995 ? `${Math.max(0, Math.round(d * 100))} cm` : `${d.toFixed(1).replace('.', ',')} m`;
      el.dataset.level = d < 0.25 ? '3' : d < 0.6 ? '2' : '1';
      const i = this.view.insets, mid = i.left + (innerWidth - i.left - i.right) / 2;
      const p = this.view.mode === 'cabin' ? { x: mid, y: k > 0 ? innerHeight - i.bottom - 60 : i.top + 30 } : this.view.project({ x: c.x + u.x * k, z: c.z + u.z * k }, 0.4);
      el.style.transform = `translate(${p.x.toFixed(0)}px, ${p.y.toFixed(0)}px) translate(-50%, -50%)`;
    };
    put(this.radarF, s.radar.front, 2.25); put(this.radarR, s.radar.rear, -2.25);
  }
  /** Pour les tests : angle de la voiture en degrés. */
  get heading(): number { return deg(this.session.car.pose.theta); }
}
