import { SPECS, type CarSpec } from '../core/car-spec.ts';
import { bounds, dirOf, dist, polyDist, toLocal, wrap, type V2 } from '../core/geometry.ts';
import { inspect, score, type ParkingReport, type Score } from '../core/parking.ts';
import { Vehicle, type CarEvent, type Gear, type Pose } from '../core/vehicle.ts';
import type { World } from '../core/world.ts';
import type { ParkedCar, Slot } from '../city/layout.ts';
import { STRIPS } from '../city/plan.ts';
import { onStrip, stripFrame } from '../city/layout.ts';
import { Life, type PlayerState } from './life.ts';
import { Coach } from './coach.ts';
import type { Lesson } from './lessons.ts';
import { buildFree, buildScene, type LevelDef, type Scene } from './levels.ts';
import { demoFor, parFor, reversesIn } from './par.ts';
import { Autopilot } from './script.ts';

export type Goal = { kind: 'level'; def: LevelDef } | { kind: 'lesson'; lesson: Lesson } | { kind: 'free' };
export interface Radar { front: number; rear: number }

/** Une partie en cours : la voiture, le décor, le compte des coups et des chocs. */
export class Session {
  readonly car: Vehicle;
  scene: Scene;
  readonly parked: ParkedCar[];
  coach: Coach | null = null;
  pilot: Autopilot | null = null;
  bumps = 0;
  kerbs = 0;
  moves = 0;
  report: ParkingReport | null = null;
  /** Place visée (en balade : la plus proche). */
  slot: Slot | null;
  radar: Radar = { front: 9, rear: 9 };
  /** Déplacement de la dernière image, pour faire tourner les roues. */
  ds = 0;
  accel = 0;
  life: Life;
  /** Clignotant : -1 à gauche, 1 à droite. */
  blink: -1 | 0 | 1 = 0;
  private turned = false;
  readonly goal: Goal;
  readonly spec: CarSpec;
  private readonly world: World;
  private free: Slot[] = [];
  private runDir = 0;
  private runLen = 0;
  private started = false;

  constructor(goal: Goal, tyres: '15' | '16', world: World) {
    this.goal = goal; this.world = world; this.spec = SPECS[tyres];
    this.car = new Vehicle(this.spec);
    if (goal.kind === 'free') {
      const f = buildFree(Math.floor(Math.random() * 1e6));
      this.free = f.slots; this.parked = f.parked;
      const spawn: Pose = { x: -27.9, z: 55.6, theta: Math.atan2(22, 30) + Math.PI };
      this.scene = { slot: null, noseIn: true, spawn, parked: f.parked, obstacles: f.obstacles, heading: spawn.theta, side: 1 };
    } else {
      this.scene = goal.kind === 'level' ? buildScene(goal.def) : goal.lesson.scene(this.spec);
      // Le reste de la ville est garni aussi, sauf la bande de l'exercice (et tout le parking Jean Jaurès s'il sert).
      const c = this.scene.slot?.c ?? this.scene.spawn, used = nearestStrip(c);
      const rest = buildFree(goal.kind === 'level' ? 11 : 12, (id, road) => id === used.id || (used.road === 'jaures' && road === 'jaures'));
      this.parked = [...this.scene.parked, ...rest.parked];
      this.scene = { ...this.scene, obstacles: [...this.scene.obstacles, ...rest.obstacles] };
    }
    this.slot = this.scene.slot;
    world.setDynamic(this.scene.obstacles);
    this.car.reset(this.scene.spawn, 'P');
    if (goal.kind === 'lesson') this.coach = new Coach(goal.lesson, this.car, this.scene);
    this.life = this.populate(goal.kind === 'lesson');
  }
  private get player(): PlayerState { return { body: this.car.body, centre: this.car.centre, speed: this.car.speed, gear: this.car.gear, theta: this.car.pose.theta, blink: this.blink }; }
  /** Même côté une deuxième fois : on l'éteint. */
  signal(side: -1 | 1): void { this.blink = this.blink === side ? 0 : side; this.turned = false; }
  /** En balade, ça circule partout. En niveau, seulement sur la voie d'en face. En leçon et en démo, la rue est calme. */
  private populate(calm: boolean): Life {
    if (this.goal.kind === 'free') return new Life(this.player, { cars: 20, walkers: 40 });
    const a = this.scene.spawn, b = this.scene.slot?.c ?? a, far = calm ? 16 : 2.6;
    const lane = this.scene.slot ? Array.from({ length: 13 }, (_, i) => { const t = -0.3 + i * 0.15, d = dirOf(this.scene.heading), l = (b.x - a.x) * d.x + (b.z - a.z) * d.z; return { x: a.x + d.x * l * t, z: a.z + d.z * l * t }; }) : [a];
    return new Life(this.player, { cars: 14, walkers: 36, quiet: lane, quietDist: far });
  }
  /** Fait vivre la rue ; appelé une fois par image. */
  live(dt: number): void { this.life.update(dt, this.player); this.world.setMoving(this.life.obstacles()); }
  get par(): number { return this.goal.kind === 'level' ? parFor(this.goal.def, this.spec.id) : 3; }
  get creepAllowed(): boolean { return this.goal.kind !== 'lesson' && !this.pilot; }

  startDemo(): void {
    if (this.goal.kind !== 'level') return;
    this.car.reset(this.scene.spawn, 'P');
    this.bumps = this.kerbs = this.moves = 0; this.runDir = 0; this.runLen = 0; this.started = false;
    this.life = this.populate(true);
    this.pilot = new Autopilot(this.car, demoFor(this.goal.def, this.spec.id));
  }

  step(dt: number, input: { wheelTarget: number; throttle: number; brake: number; gear: Gear }, creep: boolean): CarEvent[] {
    const before = this.car.odometer, v0 = this.car.speed, th = this.car.pose, g0 = this.car.gear;
    let ev: CarEvent[] = [];
    if (this.pilot) {
      const c = this.pilot.tick(dt), max = 300 * dt;
      this.car.wheelDeg += Math.max(-max, Math.min(max, c.wheelTarget - this.car.wheelDeg));
      if (c.ds) this.car.move(c.ds, this.world, ev);
    } else {
      this.car.gear = input.gear;
      const free = this.goal.kind === 'free';
      ev = this.car.step(dt, input, this.world, { maxSpeed: free && input.gear === 'D' ? 8.4 : 1.3, creep: creep && this.creepAllowed });
    }
    const u = dirOf(th.theta), dx = this.car.pose.x - th.x, dz = this.car.pose.z - th.z;
    const signed = Math.sign(dx * u.x + dz * u.z) * (this.car.odometer - before);
    this.ds += signed;
    this.accel += ((this.car.speed - v0) / dt - this.accel) * Math.min(1, dt * 8);
    this.count(signed);
    // Comme en vrai : il s'arrête tout seul après un virage. En manœuvre, il reste jusqu'au P.
    if (this.blink) {
      const w = this.car.wheelDeg * this.blink;
      if (w > 120) this.turned = true;
      if (this.car.gear === 'P' && g0 !== 'P') this.blink = 0;
      else if (this.turned && w < 30 && this.car.speed > 2) this.blink = 0;
    }
    for (const e of ev) { if (e.type === 'bump') this.bumps++; else this.kerbs++; }
    return ev;
  }

  /** Un coup = un trajet dans un sens. L'approche en marche avant avant de reculer est gratuite. */
  private count(ds: number): void {
    if (!ds) return;
    const d = Math.sign(ds);
    if (d !== this.runDir) { this.runDir = d; this.runLen = 0; }
    const was = this.runLen; this.runLen += Math.abs(ds);
    if (was < 0.08 && this.runLen >= 0.08) {
      const approach = this.goal.kind === 'level' ? reversesIn(this.goal.def) : true;
      if (d < 0) this.started = true;
      if (!approach || this.started) this.moves++;
    }
  }

  /** Mise à jour plus lente : place visée, distances aux obstacles. */
  sense(): void {
    if (this.goal.kind === 'free') {
      const c = this.car.centre;
      let best: Slot | null = null, bd = 13;
      for (const s of this.free) { const d = dist(s.c, c); if (d < bd) { bd = d; best = s; } }
      this.slot = best;
    }
    this.report = this.slot ? inspect(this.spec, this.car.pose, this.slot) : null;
    const body = this.car.body, mid = this.car.centre;
    const r: Radar = { front: 9, rear: 9 };
    const hw = this.spec.width / 2 + 0.12;
    for (const o of this.world.near(bounds(body, 1.8))) {
      // Ce qui est devant ou derrière, dans la largeur de la voiture.
      const pts = o.poly.flatMap((p, i) => { const q = o.poly[(i + 1) % o.poly.length]; return [p, { x: (p.x * 2 + q.x) / 3, z: (p.z * 2 + q.z) / 3 }, { x: (p.x + q.x * 2) / 3, z: (p.z + q.z * 2) / 3 }]; });
      const loc = pts.map((p) => toLocal(mid, this.car.pose.theta, p));
      const inFront = loc.some((p) => p.x > 1 && Math.abs(p.z) < hw), behind = loc.some((p) => p.x < -1 && Math.abs(p.z) < hw);
      if (!inFront && !behind) continue;
      const d = polyDist(body, o.poly);
      if (inFront && d < r.front) r.front = d;
      if (behind && d < r.rear) r.rear = d;
    }
    this.radar = r;
  }

  result(): Score | null {
    if (!this.slot || !this.report) return null;
    return score(this.report, this.slot, { bumps: this.bumps, kerbs: this.kerbs, moves: Math.max(1, this.moves), par: this.par });
  }
  /** Ce qui empêche de valider, en clair. */
  whyNot(): string {
    const r = this.report, s = this.slot;
    if (!r || !s || !r.almost) return "Tu n'es pas encore dans la place.";
    if (r.angle >= 12) return 'Tu es encore de travers dans la place.';
    if (s.kind === 'parallel') {
      if (Math.max(r.kerbFront, r.kerbRear) >= 0.6) return `Trop loin du trottoir : ${Math.round(Math.max(r.kerbFront, r.kerbRear) * 100)} cm. Vise moins de 35.`;
      return 'Tu dépasses de la place : avance ou recule un peu.';
    }
    if (Math.min(r.sideLeft, r.sideRight) <= -0.02) return `Tu mords la ligne de ${r.sideLeft < r.sideRight ? 'gauche' : 'droite'}.`;
    return 'Tu dépasses de la place : avance ou recule un peu.';
  }
  freed(): void { this.bumps = this.kerbs = this.moves = 0; this.started = false; this.runDir = 0; this.runLen = 0; }
  /** Retire une place réussie de la balade. */
  take(s: Slot): void { this.free = this.free.filter((q) => q !== s); }
}

function nearestStrip(c: V2): { id: string; road: string } {
  let best = STRIPS[0], bd = Infinity;
  for (const s of STRIPS) { const f = stripFrame(s.id); for (let t = s.from; t <= s.to; t += 2) { const d = dist(c, onStrip(f, t, f.kerb - f.depth / 2)); if (d < bd) { bd = d; best = s; } } }
  return best;
}

/** Schéma vu de dessus d'un niveau, pour les cartes du menu. */
export function sketch(def: LevelDef, color: string): string {
  const sc = buildScene(def), s = sc.slot!;
  const inv = (p: V2): V2 => toLocal(s.c, sc.heading, p);
  const rect = (c: V2, th: number, l: number, w: number, fill: string, r: number, extra = '') => {
    const q = inv(c), a = (wrap(th - sc.heading) * 180) / Math.PI;
    return `<rect x="${(-l / 2).toFixed(2)}" y="${(-w / 2).toFixed(2)}" width="${l.toFixed(2)}" height="${w.toFixed(2)}" rx="${r}" fill="${fill}" ${extra} transform="translate(${q.x.toFixed(2)} ${q.z.toFixed(2)}) rotate(${a.toFixed(1)})"/>`;
  };
  const cars = sc.parked.filter((p) => dist(p.c, s.c) < 13).map((p) => rect(p.c, p.theta, { mini: 3.6, citadine: 4.05, break: 4.55, van: 4.95 }[p.kind as string]!, { mini: 1.62, citadine: 1.74, break: 1.8, van: 1.92 }[p.kind as string]!, '#fff3df', 0.5)).join('');
  const side = s.kind === 'parallel' ? s.kerbSide : sc.side, edge = side * (s.kind === 'parallel' ? s.width / 2 : 2.6);
  const shift = s.kind === 'parallel' ? -side * 1.9 : -side * 2.4;
  const kerb = `<rect x="-14" y="${side > 0 ? edge.toFixed(2) : (edge - 6).toFixed(2)}" width="28" height="6" fill="#f8d9b8"/>`;
  const at = sc.spawn, mid = { x: at.x + Math.cos(at.theta) * 1.35, z: at.z + Math.sin(at.theta) * 1.35 };
  const car = inv(mid);
  const mine = { x: Math.max(-6.3, car.x), z: car.z };
  return `<svg viewBox="-9 ${(shift - 4.2).toFixed(2)} 18 8.4" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect x="-14" y="-14" width="28" height="28" fill="#8f92c6"/>${kerb}${rect(s.c, s.theta, s.length - 0.3, s.width - 0.2, '#e6f25c', 0.35)}${cars}<g transform="translate(${mine.x.toFixed(2)} ${mine.z.toFixed(2)})"><rect x="-1.975" y="-.85" width="3.95" height="1.7" rx=".6" fill="${color}"/><rect x="-1.300" y="-.62" width="2.100" height="1.24" rx=".3" fill="#27235f"/></g></svg>`;
}
