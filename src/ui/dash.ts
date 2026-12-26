import type { Vehicle, Gear } from '../core/vehicle.ts';
import { clamp, deg } from '../core/geometry.ts';
import { sound } from '../audio.ts';
import { h, icon } from './dom.ts';

export interface Input {
  wheelTarget: number;
  throttle: number;
  brake: number;
  gear: Gear;
}
type Glow = 'left' | 'right' | 'centre' | Gear | 'gas' | null;

const FRACTIONS = ['', '¼', '½', '¾'];
/** « 1 tour ¼ à droite » : lisible d'un coup d'œil, comme on le dirait en vrai. */
export function turnsLabel(d: number, max: number): string {
  const a = Math.abs(d), side = d > 0 ? 'à droite' : 'à gauche';
  if (a > max * 0.985) return `À fond ${side}`;
  if (a < 7) return 'Droit';
  const q = Math.max(1, Math.round(a / 90)), full = Math.floor(q / 4), f = FRACTIONS[q % 4];
  if (!full) return `${f} de tour ${side}`.replace('½ de tour', '½ tour');
  return `${full} tour${f ? ` ${f}` : ''} ${side}`;
}

const ARC = 132; // demi-ouverture de la jauge, en degrés
const polar = (r: number, a: number): string => { const t = ((a - 90) * Math.PI) / 180; return `${(100 + r * Math.cos(t)).toFixed(2)} ${(100 + r * Math.sin(t)).toFixed(2)}`; };
const arc = (r: number, a0: number, a1: number): string => `M${polar(r, a0)}A${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${polar(r, a1)}`;

/** Poste de conduite : volant, levier P R N D, pédales. Souris, doigts et clavier. */
export class Dash {
  readonly el: HTMLElement;
  readonly input: Input = { wheelTarget: 0, throttle: 0, brake: 0, gear: 'P' };
  /** Actif seulement quand on conduit. */
  enabled = false;
  onKey: (k: string) => void = () => {};
  onGear: (g: Gear) => void = () => {};
  onBlink: (side: -1 | 1) => void = () => {};

  private rim!: SVGGElement;
  private fill!: SVGPathElement;
  private label = h('strong', { class: 'turns' });
  private angle = h('span', { class: 'angle' });
  private speed = h('span', { class: 'speed' });
  private wheelEl!: HTMLElement;
  private knob!: HTMLElement;
  private gears = new Map<Gear, HTMLButtonElement>();
  private quick: Record<'left' | 'centre' | 'right', HTMLButtonElement>;
  private blinkers: [HTMLButtonElement, HTMLButtonElement];
  private gas: HTMLButtonElement;
  private brakePedal: HTMLButtonElement;
  private keys = new Set<string>();
  /** Lettre de la touche en haut à gauche, selon le clavier. */
  lookKey = 'A';
  private held = { gas: false, brake: false };
  private ramp = 0;
  private grab: { id: number; last: number } | null = null;
  private max = 477;
  private wasLocked = false;
  private wantGear: Gear | null = null;

  constructor() {
    const quick = (k: 'left' | 'centre' | 'right', text: string, aria: string, f: number) =>
      h('button', { class: `quick ${k}`, type: 'button', 'aria-label': aria, onclick: () => { if (!this.enabled) return; sound.click(); this.input.wheelTarget = f * this.max; } }, text);
    this.quick = { left: quick('left', 'À fond', 'Volant à fond à gauche', -1), centre: quick('centre', 'Droit', 'Volant droit', 0), right: quick('right', 'À fond', 'Volant à fond à droite', 1) };
    this.wheelEl = this.buildWheel();
    const blinker = (side: -1 | 1, name: string) => h('button', { type: 'button', class: `blink ${side < 0 ? 'l' : 'r'}`, 'aria-label': name, title: `${name} (touche ${side < 0 ? 1 : 2})`, 'aria-pressed': 'false', html: icon.blink, onclick: () => { if (this.enabled) this.onBlink(side); } });
    this.blinkers = [blinker(-1, 'Clignotant gauche'), blinker(1, 'Clignotant droit')];
    this.gas = this.pedal('gas', 'Avance', 'Accélérateur');
    this.brakePedal = this.pedal('brake', 'Frein', 'Frein');
    this.el = h('div', { class: 'dash' },
      h('div', { class: 'steer' }, this.wheelEl, ...this.blinkers, h('div', { class: 'quicks' }, this.quick.left, this.quick.centre, this.quick.right)),
      h('div', { class: 'read' }, this.label, this.angle, this.speed),
      this.buildLever(),
      h('div', { class: 'pedals' }, this.brakePedal, this.gas),
    );
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.release());
  }

  private buildWheel(): HTMLElement {
    const el = h('div', { class: 'wheel', role: 'slider', tabindex: 0, 'aria-label': 'Volant', 'aria-valuemin': -100, 'aria-valuemax': 100, 'aria-valuenow': 0 });
    const ticks = [-1, -0.5, 0.5, 1].map((t) => t * ARC).map((a) => `<path d="M${polar(88, a)}L${polar(98, a)}" class="tick"/>`).join('');
    el.innerHTML = `<svg viewBox="0 0 200 200">
      <path class="gauge" d="${arc(93, -ARC, ARC)}"/><path class="fill"/>${ticks}<path class="zero" d="M${polar(86, 0)}L${polar(99, 0)}"/>
      <g class="rim">
        <circle cx="100" cy="100" r="68" class="hoop"/><circle cx="100" cy="100" r="68" class="shine"/>
        <path class="spoke" d="M40 96 C62 92 76 92 100 92 C124 92 138 92 160 96 L158 112 C138 110 128 116 122 126 L112 164 L88 164 L78 126 C72 116 62 110 42 112Z"/>
        <circle cx="100" cy="104" r="21" class="hub"/>
        <path class="logo" d="M95 115V94h7a6.500 6.500 0 0 1 0 13h-7"/>
        <path class="mark" d="${arc(68, -9, 9)}"/>
      </g></svg>`;
    this.rim = el.querySelector('.rim')!; this.fill = el.querySelector('.fill')!;
    /** Près du moyeu, un millimètre ferait tourner d'un quart de tour : on compte comme si on tenait la jante. */
    const grip = (e: PointerEvent) => { const r = el.getBoundingClientRect(); return Math.min(1, Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) / (r.width * 0.34)); };
    const ang = (e: PointerEvent) => { const r = el.getBoundingClientRect(); return deg(Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2)); };
    el.addEventListener('pointerdown', (e) => { if (!this.enabled) return; el.setPointerCapture(e.pointerId); this.grab = { id: e.pointerId, last: ang(e) }; el.classList.add('grab'); e.preventDefault(); });
    el.addEventListener('pointermove', (e) => {
      if (!this.grab || e.pointerId !== this.grab.id) return;
      const a = ang(e); let d = a - this.grab.last; if (d > 180) d -= 360; if (d < -180) d += 360;
      this.grab.last = a; this.input.wheelTarget = clamp(this.input.wheelTarget + d * grip(e) * (e.pointerType === 'mouse' ? 0.8 : 1), -this.max, this.max);
    });
    const end = (e: PointerEvent) => { if (this.grab?.id === e.pointerId) { this.grab = null; el.classList.remove('grab'); this.snapCentre(); } };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    return el;
  }
  /** Le point milieu accroche un peu : on retrouve le « tout droit » sans tâtonner. */
  private snapCentre(): void { if (Math.abs(this.input.wheelTarget) < 9) this.input.wheelTarget = 0; }

  private buildLever(): HTMLElement {
    this.knob = h('div', { class: 'knob' });
    const names: Record<Gear, string> = { P: 'Parking', R: 'Marche arrière', N: 'Point mort', D: 'Marche avant' };
    const list = (['P', 'R', 'N', 'D'] as Gear[]).map((g) => {
      const b = h('button', { type: 'button', class: 'gear', 'aria-label': names[g], title: names[g], onclick: () => { if (this.enabled) this.shift(g); } }, g);
      this.gears.set(g, b); return b;
    });
    const gate = h('div', { class: 'lever', role: 'group', 'aria-label': 'Levier de vitesse' }, h('div', { class: 'slot' }, this.knob), h('div', { class: 'gears' }, ...list));
    let drag = false;
    const pick = (e: PointerEvent) => { const r = gate.getBoundingClientRect(); const i = clamp(Math.floor(((e.clientY - r.top) / r.height) * 4), 0, 3); this.shift((['P', 'R', 'N', 'D'] as Gear[])[i]); };
    gate.addEventListener('pointerdown', (e) => { if (!this.enabled) return; drag = true; gate.setPointerCapture(e.pointerId); pick(e); e.preventDefault(); });
    gate.addEventListener('pointermove', (e) => { if (drag) pick(e); });
    gate.addEventListener('pointerup', () => { drag = false; }); gate.addEventListener('pointercancel', () => { drag = false; });
    return gate;
  }
  private pedal(k: 'gas' | 'brake', text: string, aria: string): HTMLButtonElement {
    const b = h('button', { class: `pedal ${k}`, type: 'button', 'aria-label': aria }, h('i'), h('span', {}, text));
    const on = (e: PointerEvent) => { if (!this.enabled) return; b.setPointerCapture(e.pointerId); this.held[k] = true; b.classList.add('on'); e.preventDefault(); };
    const off = () => { this.held[k] = false; b.classList.remove('on'); };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    return b;
  }

  shift(g: Gear): void { if (this.input.gear === g && !this.wantGear) return; this.wantGear = g; }
  release(): void { this.keys.clear(); this.held.gas = this.held.brake = false; this.gas.classList.remove('on'); this.brakePedal.classList.remove('on'); this.grab = null; }
  reset(gear: Gear, max: number): void { this.release(); this.max = max; this.input.gear = gear; this.input.wheelTarget = 0; this.wantGear = null; this.wasLocked = false; }

  private key(e: KeyboardEvent, down: boolean): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const map: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'brake' };
    // Lettres repérées par leur place : ZQSD, A et E en AZERTY ; WASD, Q et E en QWERTY.
    const place: Record<string, string> = { KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down', KeyQ: 'lookL', KeyE: 'lookR' };
    const raw = e.key.length === 1 ? e.key.toLowerCase() : e.key, k = map[raw] ?? place[e.code];
    if (e.code === 'KeyQ' && /^[a-z]$/.test(raw)) this.lookKey = raw.toUpperCase();
    if ((e.code === 'KeyA' && raw === 'a') || (e.code === 'KeyW' && raw === 'w')) this.lookKey = 'Q';
    if (!this.enabled) { if (down && raw === 'Escape') this.onKey('Escape'); return; }
    if (k) {
      e.preventDefault();
      if (down) {
        if (e.shiftKey && (k === 'left' || k === 'right')) { this.input.wheelTarget = (k === 'left' ? -1 : 1) * this.max; return; }
        this.keys.add(k);
      } else { this.keys.delete(k); if (k === 'left' || k === 'right') { this.ramp = 0; this.snapCentre(); } }
      return;
    }
    if (!down || e.repeat) return;
    // Repérées par leur place : en AZERTY, la touche 1 donne « & » et la 2 « é ».
    const side = e.code === 'Digit1' || e.code === 'Numpad1' ? -1 : e.code === 'Digit2' || e.code === 'Numpad2' ? 1 : 0;
    if (side) { e.preventDefault(); this.onBlink(side); return; }
    if (raw === 'c') this.input.wheelTarget = 0;
    else if (raw === 'p' || raw === 'r' || raw === 'n') this.shift(raw.toUpperCase() as Gear);
    else this.onKey(raw);
  }

  /** Traduit clavier et doigts en commandes. hold : la monitrice freine. */
  tick(dt: number, car: Vehicle, hold: boolean): Input {
    const k = this.keys, i = this.input;
    const dir = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0);
    if (dir) {
      // Un petit appui donne quelques degrés, un appui long accélère. En roulant vite, le volant est plus calme.
      if (this.ramp === 0) i.wheelTarget = car.wheelDeg; // on reprend le volant là où il est
      this.ramp = Math.min(1, this.ramp + dt * 1.5);
      const calm = 1 / (1 + Math.max(0, Math.abs(car.speed) - 1.5) * 0.28);
      // Pour revenir vers le milieu, les mains vont plus vite.
      const home = car.wheelDeg * dir < 0 ? 1.5 : 1;
      i.wheelTarget = clamp(i.wheelTarget + dir * (70 + 260 * this.ramp ** 1.5) * calm * home * dt, -this.max, this.max);
    } else if (!this.grab && car.gear === 'D' && car.speed > 2 && !hold) {
      // Comme en vrai, le volant revient tout seul au milieu quand on roule. À l'allure d'une manœuvre, il reste où il est.
      const back = 35 + 16 * (car.speed - 2);
      i.wheelTarget -= clamp(i.wheelTarget, -back * dt, back * dt);
    }
    // Flèches haut et bas : le levier suit tout seul.
    const up = k.has('up'), down = k.has('down');
    if (up && i.gear !== 'D') this.wantGear = 'D';
    if (down && !up && i.gear !== 'R') this.wantGear = 'R';
    let brake = this.held.brake || k.has('brake') ? 1 : 0;
    let throttle = this.held.gas || (up && i.gear === 'D') || (down && i.gear === 'R') ? 1 : 0;
    if (this.wantGear) {
      // Comme en vrai : on s'arrête avant de changer de sens.
      if (Math.abs(car.speed) > 0.12) { brake = 1; throttle = 0; }
      else { i.gear = this.wantGear; this.wantGear = null; sound.lever(); this.onGear(i.gear); }
    }
    if (hold) { brake = 1; throttle = 0; }
    i.brake = brake; i.throttle = brake ? 0 : throttle;
    const locked = Math.abs(car.wheelDeg) > this.max - 1;
    if (locked && !this.wasLocked) sound.lock();
    this.wasLocked = locked;
    return i;
  }
  /** Vrai si on appuie sur une pédale pour rouler, même retenu par la monitrice. */
  /** Tête : -1 vers la gauche, 1 vers la droite. */
  get look(): number { return +this.keys.has('lookR') - +this.keys.has('lookL'); }
  get pushing(): boolean { return this.held.gas || this.keys.has('up') || this.keys.has('down'); }

  /** side : clignotant mis ; lit : allumé à cet instant. */
  paintBlink(side: number, lit: boolean): void {
    this.blinkers.forEach((b, i) => { const on = side === (i ? 1 : -1); b.classList.toggle('lit', on && lit); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  }

  paint(car: Vehicle, glow: Glow, drive: { throttle: number; brake: number }): void {
    const f = car.wheelDeg / this.max;
    this.rim.setAttribute('transform', `rotate(${car.wheelDeg.toFixed(1)} 100 100)`);
    this.fill.setAttribute('d', Math.abs(f) < 0.004 ? '' : arc(93, 0, f * ARC));
    this.wheelEl.classList.toggle('locked', Math.abs(f) > 0.985);
    const text = turnsLabel(car.wheelDeg, this.max);
    if (this.label.textContent !== text) { this.label.textContent = text; this.wheelEl.setAttribute('aria-valuetext', text); this.wheelEl.setAttribute('aria-valuenow', String(Math.round(f * 100))); }
    const a = Math.round(Math.abs(deg(car.steer)));
    this.angle.textContent = `Roues à ${a}°`;
    this.speed.textContent = `${Math.round(Math.abs(car.speed) * 3.6)} km/h`;
    const idx = ['P', 'R', 'N', 'D'].indexOf(car.gear);
    this.knob.style.setProperty('--i', String(idx));
    this.gears.forEach((b, g) => { b.classList.toggle('on', g === car.gear); b.classList.toggle('glow', glow === g); b.setAttribute('aria-pressed', String(g === car.gear)); });
    for (const q of ['left', 'centre', 'right'] as const) this.quick[q].classList.toggle('glow', glow === q);
    this.gas.classList.toggle('glow', glow === 'gas');
    this.gas.classList.toggle('on', drive.throttle > 0); this.brakePedal.classList.toggle('on', drive.brake > 0 && (this.held.brake || this.keys.has('brake')));
    const t = car.gear === 'R' ? 'Recule' : car.gear === 'D' ? 'Avance' : 'Accélère';
    const lab = this.gas.lastElementChild!; if (lab.textContent !== t) lab.textContent = t;
  }
}
