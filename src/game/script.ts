import type { Vehicle } from '../core/vehicle.ts';

/** Un geste : volant à w (−1 à fond à gauche, +1 à fond à droite), puis d mètres (négatif : recule). */
export interface Move { w: number; d: number }

/**
 * Exécute une manœuvre enregistrée sur le vrai modèle de voiture :
 * tourne le volant à l'arrêt, puis roule exactement la distance prévue.
 */
export class Autopilot {
  index = 0;
  phase: 'wheel' | 'move' | 'done' = 'wheel';
  private left = 0;
  private wait = 0.5;

  readonly moves: Move[];
  private readonly car: Vehicle;

  constructor(car: Vehicle, moves: Move[]) {
    this.car = car;
    this.moves = moves;
    this.phase = moves.length ? 'wheel' : 'done';
  }
  get current(): Move | null { return this.moves[this.index] ?? null; }

  /** Renvoie la consigne de volant et la distance à parcourir pendant dt. */
  tick(dt: number, topSpeed = 1.15): { wheelTarget: number; ds: number } {
    const m = this.current;
    if (!m || this.phase === 'done') return { wheelTarget: this.car.wheelDeg, ds: 0 };
    const wheelTarget = m.w * this.car.wheelMax;
    if (this.wait > 0) { this.wait -= dt; this.car.speed = 0; return { wheelTarget: this.car.wheelDeg, ds: 0 }; }
    if (this.phase === 'wheel') {
      this.car.speed = 0;
      if (Math.abs(this.car.wheelDeg - wheelTarget) < 0.5) {
        this.car.wheelDeg = wheelTarget;
        this.phase = 'move'; this.left = Math.abs(m.d); this.car.gear = m.d < 0 ? 'R' : 'D'; this.wait = 0.35;
      }
      return { wheelTarget, ds: 0 };
    }
    // Freine pour s'arrêter pile à la bonne distance.
    const sgn = Math.sign(m.d);
    const cap = Math.min(topSpeed, Math.sqrt(2 * 0.9 * Math.max(this.left, 0.0005)));
    let sp = Math.min(Math.abs(this.car.speed) + 0.9 * dt, cap);
    let ds = sp * dt;
    if (ds >= this.left) { ds = this.left; sp = 0; }
    this.left -= ds;
    this.car.speed = sgn * sp;
    if (this.left <= 1e-6) {
      this.car.speed = 0;
      this.index++;
      this.wait = 0.45;
      this.phase = this.index >= this.moves.length ? 'done' : 'wheel';
    }
    return { wheelTarget, ds: sgn * ds };
  }
}

/** Nombre de coups : chaque trajet dans un sens compte pour un, l'approche en marche avant ne compte pas. */
export function countMoves(moves: Move[], reverseIn: boolean): number {
  let n = 0, last = 0;
  for (const m of moves) {
    if (Math.abs(m.d) < 0.03) continue;
    const s = Math.sign(m.d);
    if (s !== last) { if (!(reverseIn && n === 0 && s > 0)) n++; last = s; }
  }
  return n;
}
