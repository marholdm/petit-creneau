import { bounds, circlePoly, dirOf, dist, dot, norm, overlapDepth, rectPoly, right, rng, sub, v, type Poly, type V2 } from '../core/geometry.ts';
import { PARKED, type ParkedId } from '../core/car-spec.ts';
import type { Gear } from '../core/vehicle.ts';
import { cityLayout, fillet, obstacle, type Obstacle } from '../city/layout.ts';
import { LOOPS, ZEBRAS, zebraFrame } from '../city/plan.ts';

/** Ligne fermée, repérée par la distance parcourue. */
export class Track {
  readonly pts: Poly;
  readonly length: number;
  private readonly cum: number[] = [0];
  constructor(pts: Poly) {
    this.pts = pts.filter((p, i) => dist(p, pts[(i + 1) % pts.length]) > 0.02);
    for (let i = 0; i < this.pts.length; i++) this.cum.push(this.cum[i] + dist(this.pts[i], this.pts[(i + 1) % this.pts.length]));
    this.length = this.cum[this.pts.length];
  }
  at(s: number): V2 {
    s = ((s % this.length) + this.length) % this.length;
    let lo = 0, hi = this.pts.length;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const a = this.pts[lo], b = this.pts[(lo + 1) % this.pts.length], t = (s - this.cum[lo]) / (this.cum[lo + 1] - this.cum[lo] || 1);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }
  nearest(p: V2): { s: number; d: number } {
    let best = { s: 0, d: Infinity };
    for (let s = 0; s < this.length; s += 0.5) { const d = dist(p, this.at(s)); if (d < best.d) best = { s, d }; }
    return best;
  }
}

/** Voies de circulation : on roule à droite, donc décalé de l'axe de la rue. */
const LANE = 1.6;
let lanes: Track[] | null = null;
export function trafficLanes(): Track[] {
  return (lanes ??= LOOPS.map((nodes) => {
    const c = fillet(nodes, true).filter((p, i, a) => dist(p, a[(i + 1) % a.length]) > 0.05);
    return new Track(c.map((p, i) => {
      const n = right(norm(sub(c[(i + 1) % c.length], c[(i - 1 + c.length) % c.length])));
      return { x: p.x + n.x * LANE, z: p.z + n.z * LANE };
    }));
  }));
}

/** Portion commune à deux voies : croisement ou tronc commun. a et b sur la voie, oa et ob sur l'autre. */
interface Meet { a: number; b: number; other: number; oa: number; ob: number; same: boolean }
let meets: Meet[][] | null = null;
/** Écart signé le long d'une boucle de longueur L. */
const along = (d: number, L: number): number => ((((d + L / 2) % L) + L) % L) - L / 2;
/** Endroits où deux voies passent trop près pour que deux voitures s'y croisent. */
function junctions(): Meet[][] {
  if (meets) return meets;
  const lanes = trafficLanes(), pts = lanes.map((t) => Array.from({ length: Math.floor(t.length) }, (_, s) => t.at(s)));
  const out: Meet[][] = lanes.map(() => []);
  for (let i = 0; i < lanes.length; i++) for (let j = i + 1; j < lanes.length; j++) {
    const Lj = lanes[j].length, n = pts[i].length;
    const near = pts[i].map((p) => { let k = -1, bd = 2.5; pts[j].forEach((q, m) => { if (Math.abs(q.x - p.x) < bd && Math.abs(q.z - p.z) < bd) { const d = dist(p, q); if (d < bd) { bd = d; k = m; } } }); return k; });
    const first = near.indexOf(-1);
    if (first < 0) continue;
    let run: { a: number; len: number; lo: number; hi: number; from: number; last: number } | null = null;
    const close = () => {
      if (!run) return;
      const same = run.last >= 0, a = run.a, oa = run.from + run.lo, ob = run.from + run.hi;
      out[i].push({ a, b: a + run.len, other: j, oa, ob, same }); out[j].push({ a: oa, b: ob, other: i, oa: a, ob: a + run.len, same });
      run = null;
    };
    for (let q = 1; q <= n; q++) {
      const s = (first + q) % n, k = near[s];
      if (k < 0) { close(); continue; }
      if (run && Math.abs(along(k - run.from - run.last, Lj)) > 6) close();
      if (!run) run = { a: s, len: 0, lo: 0, hi: 0, from: k, last: 0 };
      else { run.len++; run.last += along(k - run.from - run.last, Lj); run.lo = Math.min(run.lo, run.last); run.hi = Math.max(run.hi, run.last); }
    }
    close();
  }
  return (meets = out);
}

interface Crossing { s: number; to: number; toS: number; a: V2; b: V2; mid: V2 }
let walks: { tracks: Track[]; crossings: Crossing[][] } | null = null;
function footpaths(): { tracks: Track[]; crossings: Crossing[][] } {
  if (walks) return walks;
  const tracks = cityLayout().walk.map((r) => new Track(r)).filter((t) => t.length > 25);
  const crossings: Crossing[][] = tracks.map(() => []);
  for (const z of ZEBRAS) {
    const f = zebraFrame(z), reach = f.hw + 1.7;
    const ends = [1, -1].map((k) => {
      const p = { x: f.p.x + f.n.x * k * reach, z: f.p.z + f.n.z * k * reach };
      let best = { i: 0, s: 0, d: Infinity };
      tracks.forEach((t, i) => { const q = t.nearest(p); if (q.d < best.d) best = { i, ...q }; });
      return best;
    });
    if (ends.some((e) => e.d > 0.8)) continue;
    for (const [e, o] of [[ends[0], ends[1]], [ends[1], ends[0]]]) crossings[e.i].push({ s: e.s, to: o.i, toS: o.s, a: tracks[e.i].at(e.s), b: tracks[o.i].at(o.s), mid: f.p });
  }
  return (walks = { tracks, crossings });
}

export interface Mover { x: number; z: number; theta: number }
export interface TrafficCar extends Mover { lane: number; s: number; speed: number; cruise: number; kind: ParkedId; color: number; animal: number; wait: number; far: boolean; poly: Poly;
  /** Voiture qui l'empêche d'avancer. */
  by: TrafficCar | null;
  /** Secondes de recul, puis d'attente, pour débloquer un carrefour. */
  back: number; hold: number;
  /** Laisse au joueur, clignotant allumé, la place de manœuvrer. */
  letting: boolean }
export interface Walker extends Mover { track: number; s: number; dir: 1 | -1; pace: number; animal: number; size: number; phase: number; going: boolean; wait: number; cross: { c: Crossing; t: number } | null; last: Crossing | null }
export interface PlayerState { body: Poly; centre: V2; speed: number; gear: Gear; theta?: number; /** Clignotant : -1 à gauche, 1 à droite. */ blink?: -1 | 0 | 1 }

const KINDS: ParkedId[] = ['mini', 'citadine', 'citadine', 'break', 'van'];
const NEAR = 24, FAR = 88;

/**
 * La vie de la rue. Peu de monde, mais toujours autour du joueur : ceux qui s'éloignent
 * réapparaissent plus loin, hors champ. Les voitures laissent toujours le joueur manœuvrer.
 */
export class Life {
  readonly cars: TrafficCar[] = [];
  readonly walkers: Walker[] = [];
  private readonly rand: () => number;
  private readonly open: number[];

  /** quiet : points près desquels aucune voiture ne doit passer, à moins de quietDist mètres. */
  constructor(player: PlayerState, opts: { cars: number; walkers: number; quiet?: V2[]; quietDist?: number; seed?: number }) {
    this.rand = rng(opts.seed ?? Math.floor(Math.random() * 1e9));
    const quiet = opts.quiet ?? [], qd = opts.quietDist ?? 0;
    this.open = trafficLanes().map((_, i) => i).filter((i) => !quiet.length || trafficLanes()[i].pts.every((_, k, a) => {
      const p = a[k], q = a[(k + 1) % a.length], n = Math.ceil(dist(p, q));
      for (let j = 0; j < n; j++) { const m = { x: p.x + ((q.x - p.x) * j) / n, z: p.z + ((q.z - p.z) * j) / n }; if (quiet.some((c) => dist(c, m) < qd)) return false; }
      return true;
    }));
    if (this.open.length) for (let i = 0; i < opts.cars; i++) {
      const c: TrafficCar = { x: 0, z: 0, theta: 0, lane: this.open[0], s: 0, speed: 5, cruise: 5.4 + this.rand() * 2, kind: KINDS[Math.floor(this.rand() * KINDS.length)], color: Math.floor(this.rand() * 8), animal: Math.floor(this.rand() * 4), wait: 0, far: false, poly: [], by: null, back: 0, hold: 0, letting: false };
      if (this.placeCar(c, player.centre, NEAR)) this.cars.push(c);
    }
    for (let i = 0; i < opts.walkers; i++) {
      const w: Walker = { x: 0, z: 0, theta: 0, track: 0, s: 0, dir: 1, pace: 0.8 + this.rand() * 0.6, animal: i % 4, size: 0.82 + this.rand() * 0.26, phase: this.rand() * 9, going: true, wait: 0, cross: null, last: null };
      if (this.placeWalker(w, player.centre, 3)) this.walkers.push(w);
    }
  }

  private pose(c: TrafficCar, s = c.s): Mover {
    const t = trafficLanes()[c.lane], a = t.at(s - 1.25), b = t.at(s + 1.25);
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, theta: Math.atan2(b.z - a.z, b.x - a.x) };
  }
  private shape(c: TrafficCar, p: Mover, grow = 0): Poly { const k = PARKED[c.kind]; return rectPoly(p, p.theta, k.length + grow, k.width + grow); }

  private placeCar(c: TrafficCar, f: V2, near: number): boolean {
    for (let i = 0; i < 40; i++) {
      c.lane = this.open[Math.floor(this.rand() * this.open.length)];
      c.s = this.rand() * trafficLanes()[c.lane].length;
      const p = this.pose(c), d = dist(p, f);
      if (d < near || d > FAR || this.cars.some((o) => o !== c && dist(o, p) < 13) || this.walkers.some((w) => w.cross && dist(w, p) < 9) || this.atJunction(c)) continue;
      Object.assign(c, p); c.speed = c.cruise * 0.7; c.wait = c.back = c.hold = 0; c.by = null; c.letting = false; c.poly = this.shape(c, p);
      return true;
    }
    return false;
  }
  private atJunction(c: TrafficCar): boolean {
    const L = trafficLanes()[c.lane].length;
    return junctions()[c.lane].some((m) => { const e = along(m.a - c.s, L); return e > -6 && e < 10; });
  }
  private placeWalker(w: Walker, f: V2, near: number): boolean {
    const { tracks } = footpaths();
    for (let i = 0; i < 60; i++) {
      w.track = Math.floor(this.rand() * tracks.length); w.s = this.rand() * tracks[w.track].length;
      const p = tracks[w.track].at(w.s), d = dist(p, f);
      if (d < near || d > 46 || this.walkers.some((o) => o !== w && dist(o, p) < 1.6)) continue;
      w.x = p.x; w.z = p.z; w.dir = this.rand() < 0.5 ? 1 : -1; w.cross = null; w.last = null; w.wait = 0;
      return true;
    }
    return false;
  }

  /** Obstacles mobiles, pour les chocs et le radar du joueur. */
  obstacles(): Obstacle[] {
    return [...this.cars.map((c) => obstacle(c.poly, 'voiture')), ...this.walkers.map((w) => obstacle(circlePoly(w, 0.3, 8), 'passant'))];
  }

  update(dt: number, player: PlayerState): void {
    for (const c of this.cars) this.drive(c, dt, player);
    for (const w of this.walkers) this.walk(w, dt, player);
  }

  /** Distance libre devant le pare-chocs, et ce qui la limite. */
  private ahead(c: TrafficCar, look: number, player: PlayerState): { d: number; who: 'player' | 'car' | 'walker' | null; car?: TrafficCar } {
    const k = PARKED[c.kind], nose = k.length / 2;
    const slow = Math.abs(player.speed) < 0.1 && player.gear === 'P';
    const cars = this.cars.filter((o) => o !== c && dist(o, c) < look + 9);
    const feet = this.walkers.filter((w) => w.cross && dist(w, c) < look + 6);
    const seePlayer = dist(player.centre, c) < look + 9;
    if (!cars.length && !feet.length && !seePlayer) return { d: Infinity, who: null };
    for (let d = 0.5; d < look; d += 1) {
      const p = this.pose(c, c.s + nose + d), slice = (m: number) => rectPoly(p, p.theta, 1.1, k.width + 2 * m);
      // Un passant arrêté sur le côté attend que la voiture passe.
      if (feet.some((w) => overlapDepth(slice(w.going ? 0.7 : 0.1), circlePoly(w, 0.35, 8)) > 0)) return { d: d - 0.5, who: 'walker' };
      if (seePlayer && overlapDepth(slice(c.letting ? 1.4 : slow ? 0.25 : 0.6), player.body) > 0) return { d: d - 0.5, who: 'player' };
      const car = cars.find((o) => overlapDepth(slice(0.2), o.poly) > 0);
      if (car) return { d: d - 0.5, who: 'car', car };
    }
    return { d: Infinity, who: null };
  }

  /** Carrefour : une seule voiture s'engage, la première arrivée. Renvoie la distance où s'arrêter et à qui céder. */
  private giveWay(c: TrafficCar, look: number): { d: number; car: TrafficCar } | null {
    const lanes = trafficLanes(), nose = PARKED[c.kind].length / 2;
    let best: { d: number; car: TrafficCar } | null = null;
    // Qui attend depuis longtemps pour une autre raison laisse passer les autres.
    const turn = (q: TrafficCar, e: number) => e + (q.wait > 3 ? 30 : 0);
    for (const m of junctions()[c.lane]) {
      const e = along(m.a - c.s - nose, lanes[c.lane].length);
      if (e <= 0 || e > look || (best && best.d <= e)) continue;
      for (const o of this.cars) {
        if (o === c || o.lane !== m.other) continue;
        const L = PARKED[o.kind].length, eo = along(m.oa - o.s - L / 2, lanes[o.lane].length);
        if (eo > 16) continue;
        // Déjà engagée : on attend qu'elle ait dégagé l'entrée. Sinon, la plus proche passe.
        const first = eo <= 0 ? -eo - L < (m.same ? Math.min(3, m.ob - m.oa) : m.ob - m.oa)
          : turn(o, eo) < turn(c, e) || (turn(o, eo) === turn(c, e) && this.cars.indexOf(o) < this.cars.indexOf(c));
        if (first) { best = { d: e, car: o }; break; }
      }
    }
    return best;
  }

  /** Place libre derrière la voiture, et la voiture qui la limite. */
  private behind(c: TrafficCar, look: number, player: PlayerState): { d: number; car?: TrafficCar } {
    const k = PARKED[c.kind];
    for (let d = 0.5; d < look; d += 1) {
      const p = this.pose(c, c.s - k.length / 2 - d), slice = rectPoly(p, p.theta, 1.1, k.width + 0.3);
      if (overlapDepth(slice, player.body) > 0 || this.walkers.some((w) => dist(w, p) < 4 && overlapDepth(slice, circlePoly(w, 0.35, 8)) > 0)) return { d: d - 0.5 };
      const car = this.cars.find((o) => o !== c && dist(o, p) < 6 && overlapDepth(slice, o.poly) > 0);
      if (car) return { d: d - 0.5, car };
    }
    return { d: look };
  }
  /** Fait reculer une voiture, et celles qui la suivent si elles la serrent. */
  private retreat(c: TrafficCar, player: PlayerState, ring: TrafficCar[], depth = 0): boolean {
    const { d, car } = this.behind(c, 5, player);
    if (d < 2 && !(car && depth < 5 && !ring.includes(car) && this.retreat(car, player, [...ring, car], depth + 1))) return false;
    c.back = 3.5; c.hold = 3;
    return true;
  }
  /** Des voitures qui s'attendent en rond : l'une d'elles recule pour laisser passer. */
  private untangle(c: TrafficCar, player: PlayerState): void {
    const ring = [c];
    for (let q = c.by; q !== c; q = q.by) {
      if (!q || q.wait < 2 || q.back > 0 || q.hold > 0 || ring.includes(q)) return;
      ring.push(q);
    }
    const room = new Map(ring.map((q) => [q, this.behind(q, 5, player).d]));
    for (const q of [...ring].sort((a, b) => room.get(b)! - room.get(a)!)) if (this.retreat(q, player, ring)) return;
  }

  private drive(c: TrafficCar, dt: number, player: PlayerState): void {
    if (dist(c, player.centre) > FAR + 8) { this.placeCar(c, player.centre, 58); return; }
    const t = trafficLanes()[c.lane];
    // Ralentit dans les virages.
    const u = this.pose(c, c.s + 2).theta, w = this.pose(c, c.s + 7).theta, bend = Math.abs(Math.atan2(Math.sin(w - u), Math.cos(w - u))) / 5;
    let want = Math.min(c.cruise, bend > 0.01 ? Math.sqrt(1.7 / bend) : 99);
    if (!player.blink) c.letting = false;
    else if (!c.letting && player.theta !== undefined && dist(c, player.centre) < 32) {
      const u = dirOf(player.theta), w = dirOf(c.theta);
      c.letting = dot(u, w) > 0.3 && dot(sub(player.centre, c), w) > 0 && dot(sub(player.centre, c), u) > 0;
    }
    const look = 7 + c.speed * c.speed * 0.22 + (c.letting ? 9 : Math.abs(player.speed) < 2.2 ? 6 : 0);
    const { d, who, car } = this.ahead(c, look, player), give = this.giveWay(c, look);
    // Reste bien en retrait de quelqu'un qui se gare : il a besoin de reculer.
    const gap = who === 'player' ? (c.letting ? 9.5 : Math.abs(player.speed) < 2.2 ? 7.5 : 3.5) : who === 'walker' ? 1.6 : 1.8;
    if (who) want = Math.min(want, Math.sqrt(2 * 2.4 * Math.max(0, d - gap)));
    if (who === 'player' && player.gear === 'R' && d < 5.5) want = -1.4; // laisse la place en reculant
    if (who === 'player' && c.letting && d < 8) want = -1.4; // clignotant : recule jusqu'à laisser deux longueurs
    if (car && car.speed < -0.2 && d < 3) want = -1.4; // celle de devant recule : on suit
    if (give) want = Math.min(want, Math.sqrt(2 * 2.4 * Math.max(0, give.d - 0.8)));
    c.by = car && d < 2.5 ? car : give && give.d < 1.6 ? give.car : null;
    if (c.back > 0) { c.back -= dt; want = -1.2; } else if (c.hold > 0) { c.hold -= dt; want = Math.min(want, 0); }
    if (want < 0 && this.behind(c, 1.5, player).d < 1) want = 0;
    const rate = want < c.speed ? 5.5 : 1.7;
    c.speed += Math.max(-rate * dt, Math.min(rate * dt, want - c.speed));
    if (Math.abs(c.speed) < 0.02 && want === 0) c.speed = 0;

    const s = (c.s + c.speed * dt + t.length) % t.length, p = this.pose(c, s), body = this.shape(c, p, 0.12), box = bounds(body);
    const near = (o: V2) => o.x > box.minX - 5 && o.x < box.maxX + 5 && o.z > box.minZ - 5 && o.z < box.maxZ + 5;
    // Seul un mouvement qui rapproche est bloqué.
    const blocks = (poly: Poly, at: V2) => near(at) && overlapDepth(body, poly) > 0 && dist(p, at) < dist(c, at);
    const stuck = blocks(player.body, player.centre) || this.cars.some((o) => o !== c && blocks(o.poly, o)) || this.walkers.some((q) => near(q) && blocks(circlePoly(q, 0.32, 8), q));
    if (stuck) c.speed = 0; else { c.s = s; Object.assign(c, p); c.poly = this.shape(c, p); }

    // Embouteillage loin des yeux : on dégage.
    c.wait = Math.abs(c.speed) < 0.15 && who !== 'player' ? c.wait + dt : 0;
    if (c.wait > 3.5 && c.by && c.back <= 0 && c.hold <= 0) this.untangle(c, player);
    if (c.wait > 7 && dist(c, player.centre) > 34) this.placeCar(c, player.centre, 50);
  }

  private turnBack(w: Walker): void {
    const { c, t } = w.cross!;
    w.cross = { c: { s: c.toS, to: w.track, toS: c.s, a: c.b, b: c.a, mid: c.mid }, t: Math.max(0.9, dist(c.a, c.b) - t) };
    w.track = c.to;
  }

  private walk(w: Walker, dt: number, player: PlayerState): void {
    const { tracks, crossings } = footpaths();
    if (dist(w, player.centre) > 52) { this.placeWalker(w, player.centre, 34); return; }
    const from = { x: w.x, z: w.z };
    const step = w.pace * dt;
    let to: V2, cross = w.cross, s = w.s;
    if (cross) {
      const { a, b, mid } = cross.c, L = dist(a, b);
      // Regarde avant de traverser ; une voiture arrêtée laisse passer.
      if (cross.t < 0.9) {
        const danger = this.cars.some((c) => c.speed > 0.8 && dist(c, mid) < 5 + c.speed * 0.9) || (Math.abs(player.speed) > 0.3 && dist(player.centre, mid) < 9);
        if (danger) { w.going = false; w.theta = Math.atan2(b.z - a.z, b.x - a.x); return; }
      }
      cross = { c: cross.c, t: cross.t + step * 1.25 };
      const k = Math.min(1, cross.t / L);
      to = v(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k);
    } else { s = w.s + step * w.dir; to = tracks[w.track].at(s); }
    // Ne rentre pas dans la voiture du joueur : attend, puis fait demi-tour.
    const foot = circlePoly(to, 0.5, 8);
    const facing = dot(sub(player.centre, from), sub(to, from)) > 0;
    if (facing && dist(player.centre, to) < 5 && overlapDepth(foot, player.body) > 0) {
      w.going = false; w.wait += dt;
      if (w.wait > 1.5) { if (w.cross) this.turnBack(w); else w.dir = -w.dir as 1 | -1; w.wait = 0; }
      return;
    }
    if (w.cross && this.cars.some((c) => dist(c, to) < 6 && overlapDepth(foot, c.poly) > 0 && dist(c, to) < dist(c, from))) {
      // Chacun attendrait l'autre : le passant fait demi-tour et libère la voiture.
      w.going = false; w.wait += dt;
      if (w.wait > 1.2) { this.turnBack(w); w.wait = 0; }
      return;
    }
    w.going = true; w.wait = 0;
    w.x = to.x; w.z = to.z;
    if (dist(from, to) > 1e-5) {
      const th = Math.atan2(to.z - from.z, to.x - from.x), d = Math.atan2(Math.sin(th - w.theta), Math.cos(th - w.theta));
      w.theta += d * Math.min(1, dt * 7);
    }
    w.phase += step * 5.5;
    if (cross) {
      w.cross = cross;
      if (cross.t >= dist(cross.c.a, cross.c.b)) { const c = cross.c; w.track = c.to; w.s = c.toS; w.dir = this.rand() < 0.5 ? 1 : -1; w.cross = null; w.last = c; }
      return;
    }
    const L = tracks[w.track].length;
    const hit = crossings[w.track].find((c) => Math.abs((((c.s - s) % L) + L * 1.5) % L - L / 2) < 0.35);
    w.s = ((s % L) + L) % L;
    if (!hit) w.last = null;
    else if (w.last !== hit && !(w.last && dist(w.last.mid, hit.mid) < 0.1)) { w.last = hit; if (this.rand() < 0.55) w.cross = { c: hit, t: 0 }; }
  }
}
