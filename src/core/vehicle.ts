import { bodyOutline, maxSteer, maxWheelDeg, type CarSpec } from './car-spec.ts';
import { clamp, toWorld, type Poly, type V2 } from './geometry.ts';

export type Gear = 'P' | 'R' | 'N' | 'D';
export interface Pose { x: number; z: number; theta: number }

export interface Controls {
  /** Consigne d'angle du volant, en degrés (positif à droite). */
  wheelTarget: number;
  throttle: number;
  brake: number;
}

export interface DriveTuning {
  /** Vitesse maxi pied au plancher (m/s). */
  maxSpeed: number;
  /** La voiture avance toute seule en D ou R, pédale relâchée, comme une vraie automatique. */
  creep: boolean;
}

/** Ce que la voiture doit savoir du décor. */
export interface Surroundings {
  /** Renvoie l'obstacle touché par la carrosserie, ou null. */
  hit(body: Poly): { tag: string; at: V2 } | null;
  /** Vrai si ce point au sol est sur la chaussée (faux : trottoir). */
  onRoad(p: V2): boolean;
}

export type CarEvent = { type: 'bump'; tag: string; at: V2; speed: number } | { type: 'kerb'; wheel: number };

export const WHEEL_RATE = 400; // vitesse maxi des mains, degrés de volant par seconde
const CREEP = 1.5; // ≈ 5,5 km/h

/** Position des 4 roues : 0 avant gauche, 1 avant droite, 2 arrière gauche, 3 arrière droite. */
export function wheelCentres(s: CarSpec, p: Pose): V2[] {
  const o = { x: p.x, z: p.z };
  return [
    toWorld(o, p.theta, s.wheelbase, -s.frontTrack / 2),
    toWorld(o, p.theta, s.wheelbase, s.frontTrack / 2),
    toWorld(o, p.theta, 0, -s.rearTrack / 2),
    toWorld(o, p.theta, 0, s.rearTrack / 2),
  ];
}

export function bodyAt(outline: Poly, p: Pose): Poly {
  const c = Math.cos(p.theta), sn = Math.sin(p.theta);
  return outline.map((q) => ({ x: p.x + c * q.x - sn * q.z, z: p.z + sn * q.x + c * q.z }));
}

/** Avance une pose de ds mètres (négatif : recule) avec un angle de braquage constant : arc exact. */
export function advance(s: CarSpec, p: Pose, steer: number, ds: number): Pose {
  const k = Math.tan(steer) / s.wheelbase;
  const dth = k * ds;
  if (Math.abs(k) < 1e-6) return { x: p.x + Math.cos(p.theta) * ds, z: p.z + Math.sin(p.theta) * ds, theta: p.theta };
  const r = 1 / k, t2 = p.theta + dth;
  return { x: p.x + r * (Math.sin(t2) - Math.sin(p.theta)), z: p.z - r * (Math.cos(t2) - Math.cos(p.theta)), theta: t2 };
}

/** Angle réel de chaque roue avant (Ackermann) pour un angle moyen donné. */
export function ackermann(s: CarSpec, steer: number): { left: number; right: number } {
  if (Math.abs(steer) < 1e-5) return { left: 0, right: 0 };
  const R = s.wheelbase / Math.tan(steer); // positif : centre de rotation à droite
  return { left: Math.atan(s.wheelbase / (R + s.frontTrack / 2)), right: Math.atan(s.wheelbase / (R - s.frontTrack / 2)) };
}

/**
 * Modèle cinématique : à l'allure d'une manœuvre, les pneus ne glissent pas,
 * la voiture tourne autour d'un point situé dans l'alignement de l'essieu arrière.
 */
export class Vehicle {
  pose: Pose = { x: 0, z: 0, theta: 0 };
  /** Vitesse signée (m/s), négative en marche arrière. */
  speed = 0;
  gear: Gear = 'P';
  /** Angle réel du volant (degrés, positif à droite). */
  wheelDeg = 0;
  odometer = 0;
  readonly outline: Poly;
  readonly wheelMax: number;
  readonly steerMax: number;
  /** Roues actuellement sur le trottoir. */
  onKerb = [false, false, false, false];
  private bumping = false;

  readonly spec: CarSpec;

  constructor(spec: CarSpec) {
    this.spec = spec;
    this.outline = bodyOutline(spec);
    this.wheelMax = maxWheelDeg(spec);
    this.steerMax = maxSteer(spec);
  }

  reset(p: Pose, gear: Gear = 'P'): void {
    this.pose = { ...p };
    this.speed = 0; this.gear = gear; this.wheelDeg = 0; this.odometer = 0;
    this.onKerb = [false, false, false, false];
    this.bumping = false;
  }

  /** Angle moyen de braquage : proportionnel au volant (crémaillère à rapport constant). */
  get steer(): number { return (this.wheelDeg / this.wheelMax) * this.steerMax; }
  get body(): Poly { return bodyAt(this.outline, this.pose); }
  get centre(): V2 {
    const s = this.spec;
    return toWorld(this.pose, this.pose.theta, (s.wheelbase + s.frontOverhang - s.rearOverhang) / 2, 0);
  }

  /** Points de contact possibles avec une bordure de 12 cm : le pneu la touche avant que le moyeu n'y soit. */
  tyrePoints(pose = this.pose): V2[][] {
    const s = this.spec, a = ackermann(s, this.steer);
    const reach = Math.sqrt(s.tyreRadius ** 2 - (s.tyreRadius - 0.12) ** 2);
    return wheelCentres(s, pose).map((c, i) => {
      const th = pose.theta + (i === 0 ? a.left : i === 1 ? a.right : 0);
      const side = (i % 2 === 0 ? -1 : 1) * (s.tyreWidth / 2);
      return [toWorld(c, th, reach, side), toWorld(c, th, -reach, side), toWorld(c, th, 0, side)];
    });
  }

  step(dt: number, c: Controls, env: Surroundings, tuning: DriveTuning): CarEvent[] {
    const events: CarEvent[] = [];
    // Le volant suit la consigne, à une vitesse de main réaliste.
    const target = clamp(c.wheelTarget, -this.wheelMax, this.wheelMax);
    this.wheelDeg += clamp(target - this.wheelDeg, -WHEEL_RATE * dt, WHEEL_RATE * dt);

    // Vitesse longitudinale.
    const sign = this.gear === 'D' ? 1 : this.gear === 'R' ? -1 : 0;
    let want = 0;
    let rate = Math.abs(this.speed) < 1.7 ? 3.2 : 2.4; // pied levé : la voiture s'arrête toute seule
    if (sign !== 0) {
      if (c.brake > 0) { want = 0; rate = 1.5 + 4 * c.brake; }
      else if (c.throttle > 0) {
        const k = Math.abs(Math.tan(this.steer)) / this.spec.wheelbase;
        const cap = k > 0.02 ? Math.min(tuning.maxSpeed, Math.sqrt(2.6 / k)) : tuning.maxSpeed;
        want = sign * cap * c.throttle; rate = Math.abs(this.speed) > Math.abs(want) ? 2 : 0.9 + 0.12 * tuning.maxSpeed;
      } else if (tuning.creep) { want = sign * CREEP; rate = 0.8; }
    } else if (this.gear === 'P') rate = 8;
    else rate = c.brake > 0 ? 5 : 0.6;
    this.speed += clamp(want - this.speed, -rate * dt, rate * dt);
    if (Math.abs(this.speed) < 1e-4) this.speed = 0;

    const ds = this.speed * dt;
    if (ds !== 0) this.move(ds, env, events);
    else this.bumping = false;
    return events;
  }

  /** Déplace la voiture en tenant compte des obstacles. Renvoie la distance vraiment parcourue. */
  move(ds: number, env: Surroundings, events: CarEvent[] = []): number {
    const n = Math.max(1, Math.ceil(Math.abs(ds) / 0.02));
    let done = 0;
    for (let i = 0; i < n; i++) {
      const next = advance(this.spec, this.pose, this.steer, ds / n);
      const hit = env.hit(bodyAt(this.outline, next));
      if (hit) {
        // On autorise à se dégager si on était déjà en contact.
        if (!this.bumping) events.push({ type: 'bump', tag: hit.tag, at: hit.at, speed: Math.abs(this.speed) });
        this.bumping = true;
        this.speed = 0;
        break;
      }
      this.pose = next;
      this.odometer += Math.abs(ds / n);
      done += ds / n;
      this.bumping = false;
      this.checkKerb(env, events);
    }
    return done;
  }

  private checkKerb(env: Surroundings, events: CarEvent[]): void {
    const pts = this.tyrePoints();
    for (let i = 0; i < 4; i++) {
      const up = pts[i].some((p) => !env.onRoad(p));
      if (up && !this.onKerb[i]) { events.push({ type: 'kerb', wheel: i }); this.speed *= 0.45; }
      this.onKerb[i] = up;
    }
  }
}
