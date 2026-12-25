import { describe, expect, it } from 'vitest';
import { SPECS } from '../src/core/car-spec.ts';
import { Vehicle } from '../src/core/vehicle.ts';
import { World } from '../src/core/world.ts';
import { inspect, score } from '../src/core/parking.ts';
import { cityLayout } from '../src/city/layout.ts';
import { STRIPS } from '../src/city/plan.ts';
import { LEVELS, buildFree, buildScene } from '../src/game/levels.ts';
import { LESSONS } from '../src/game/lessons.ts';
import { Coach } from '../src/game/coach.ts';
import { Autopilot, countMoves, type Move } from '../src/game/script.ts';
import { parFor } from '../src/game/par.ts';
import demos from '../src/game/demos.json' with { type: 'json' };

const city = cityLayout();
const world = new World(city.obstacles, city.road);

describe('chaque niveau est faisable avec la vraie voiture', () => {
  for (const def of LEVELS) for (const spec of Object.values(SPECS)) {
    it(`${def.title} (${spec.label})`, () => {
      const scene = buildScene(def);
      world.setDynamic(scene.obstacles);
      const car = new Vehicle(spec);
      car.reset(scene.spawn, 'D');
      expect(world.hit(car.body), 'départ dégagé').toBeNull();
      const moves: Move[] = (demos as unknown as Record<string, Record<string, [number, number][]>>)[def.id][spec.id].map(([w, d]) => ({ w, d }));
      const pilot = new Autopilot(car, moves);
      const events: unknown[] = [];
      for (let i = 0; i < 60 * 180 && pilot.phase !== 'done'; i++) {
        const c = pilot.tick(1 / 60);
        const max = 400 / 60;
        car.wheelDeg += Math.max(-max, Math.min(max, c.wheelTarget - car.wheelDeg));
        if (c.ds) car.move(c.ds, world, events as never);
      }
      expect(events).toEqual([]);
      const rep = inspect(spec, car.pose, scene.slot!);
      expect(rep.inside).toBe(true);
      const par = parFor(def, spec.id);
      const s = score(rep, scene.slot!, { bumps: 0, kerbs: 0, moves: countMoves(moves, def.id !== 'epi-avant' && def.id !== 'bataille-avant'), par });
      expect(s.stars).toBe(3);
    });
  }
});

describe('les leçons mènent au bon endroit quand on suit les consignes', () => {
  for (const lesson of LESSONS) for (const spec of Object.values(SPECS)) {
    it(`${lesson.title} (${spec.label})`, () => {
      const scene = lesson.scene(spec);
      world.setDynamic(scene.obstacles);
      const car = new Vehicle(spec);
      car.reset(scene.spawn, 'D');
      expect(world.hit(car.body), 'départ dégagé').toBeNull();
      const coach = new Coach(lesson, car, scene);
      const events: unknown[] = [];
      let target = 0;
      for (let i = 0; i < 60 * 240 && !coach.finished; i++) {
        const s = coach.step!;
        if (s.do === 'wheel') target = s.w * car.wheelMax;
        if (s.do === 'move') car.gear = s.gear;
        if (s.do === 'park' && Math.abs(car.speed) < 0.01) car.gear = 'P';
        const r = coach.update();
        if (r.snapWheel !== null) { target = r.snapWheel * car.wheelMax; car.wheelDeg = target; }
        if (s.do === 'read') coach.next();
        events.push(...car.step(1 / 60, { wheelTarget: target, throttle: r.hold ? 0 : 1, brake: r.hold ? 1 : 0 }, world, { maxSpeed: 1.25, creep: false }));
      }
      expect(coach.finished, `bloquée à l'étape ${coach.index}`).toBe(true);
      expect(events).toEqual([]);
      if (scene.slot) {
        const rep = inspect(spec, car.pose, scene.slot);
        const s = score(rep, scene.slot, { bumps: 0, kerbs: 0, moves: 1, par: 3 });
        expect(s.criteria.filter((c) => !c.ok), JSON.stringify(rep)).toEqual([]);
        expect(s.stars).toBe(3);
      }
    });
  }
});

describe('la ville', () => {
  it('garde les rues et les places dégagées', () => {
    const free = buildFree(12);
    const w = new World(city.obstacles, city.road);
    w.setDynamic(free.obstacles);
    for (const s of free.slots) expect(w.onRoad(s.c)).toBe(true);
    for (let i = 0; i < free.obstacles.length; i++) {
      w.setDynamic(free.obstacles.filter((_, k) => k !== i));
      expect(w.hit(free.obstacles[i].poly), `voiture garée ${i}`).toBeNull();
    }
    expect(free.slots.length).toBeGreaterThan(12);
    expect(new Set(free.slots.map((s) => s.strip.id)).size).toBeGreaterThan(STRIPS.length - 5);
  });
});
