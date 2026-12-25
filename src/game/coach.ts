import type { Vehicle } from '../core/vehicle.ts';
import { advance, type Pose } from '../core/vehicle.ts';
import type { Lesson, LessonCtx, Step } from './lessons.ts';
import type { Scene } from './levels.ts';

/**
 * Déroule une leçon. Comme en auto-école, la monitrice a ses propres pédales :
 * elle freine quand il faut s'arrêter, et ne laisse pas partir avec le mauvais volant.
 */
export class Coach {
  index = 0;
  readonly steps: Step[];
  private start: Pose;
  private stopping = false;
  readonly lesson: Lesson;
  private readonly car: Vehicle;
  private readonly scene: Scene;

  constructor(lesson: Lesson, car: Vehicle, scene: Scene) {
    this.lesson = lesson; this.car = car; this.scene = scene;
    this.steps = lesson.steps(car.spec);
    this.start = { ...car.pose };
  }
  get step(): Step | null { return this.steps[this.index] ?? null; }
  get finished(): boolean { return this.index >= this.steps.length; }
  get wheel(): number { return this.car.wheelDeg / this.car.wheelMax; }

  ctx(): LessonCtx {
    const v = this.car.speed, stop = (v * Math.abs(v)) / (2 * 6);
    return {
      spec: this.car.spec, pose: advance(this.car.spec, this.car.pose, this.car.steer, stop), start: this.start,
      wheel: this.wheel, gear: this.car.gear, slot: this.scene.slot, side: this.scene.side,
    };
  }
  next(): void { this.index++; this.start = { ...this.car.pose }; this.stopping = false; }

  /** hold : la monitrice freine. warn : ce qu'il faut corriger. */
  update(): { hold: boolean; warn: string | null; advanced: boolean; snapWheel: number | null } {
    const s = this.step, idle = { hold: true, warn: null, advanced: false, snapWheel: null };
    if (!s) return { ...idle, hold: false };
    const still = Math.abs(this.car.speed) < 0.02;
    if (s.do === 'wheel') {
      if (Math.abs(this.wheel - s.w) < 0.03 && still) { this.next(); return { ...idle, advanced: true, snapWheel: s.w }; }
      return idle;
    }
    if (s.do === 'move') {
      // Étape déjà acquise (par exemple, déjà centrée) : on passe à la suite.
      if (s.optional && !this.stopping && still && s.until(this.ctx())) { this.next(); return { ...idle, advanced: true }; }
      if (this.stopping) { if (still) { this.next(); return { ...idle, advanced: true }; } return idle; }
      const tol = s.w === 0 ? 0.045 : 0.06;
      if (Math.abs(this.wheel - s.w) > tol) return { ...idle, warn: s.w === 0 ? 'Remets le volant droit avant de rouler.' : `Volant à fond à ${s.w > 0 ? 'droite' : 'gauche'} avant de rouler.` };
      if ((this.car.gear === 'D' || this.car.gear === 'R') && this.car.gear !== s.gear) return { ...idle, warn: s.gear === 'R' ? 'Il faut reculer : passe sur R.' : 'Il faut avancer : passe sur D.' };
      if (s.until(this.ctx())) { this.stopping = true; return idle; }
      return { ...idle, hold: false };
    }
    if (s.do === 'gear') { if (this.car.gear === s.gear) { this.next(); return { ...idle, advanced: true }; } return idle; }
    if (s.do === 'park') { if (this.car.gear === 'P') { this.next(); return { ...idle, advanced: true }; } return { ...idle, hold: false }; }
    return idle;
  }
}
