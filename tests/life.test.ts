import { describe, expect, it } from 'vitest';
import { YARIS_15 } from '../src/core/car-spec.ts';
import { World } from '../src/core/world.ts';
import { overlapDepth, rectPoly } from '../src/core/geometry.ts';
import { Vehicle } from '../src/core/vehicle.ts';
import { cityLayout } from '../src/city/layout.ts';
import { Life, trafficLanes } from '../src/game/life.ts';
import { LEVELS, buildFree } from '../src/game/levels.ts';
import { Session } from '../src/game/session.ts';

const city = cityLayout(), world = new World(city.obstacles, city.road);

describe('la vie de la rue', () => {
  it('fait rouler les voitures sur la chaussée, sans frôler les voitures garées', () => {
    world.setDynamic(buildFree(5).obstacles);
    const bad: string[] = [];
    trafficLanes().forEach((t, i) => {
      for (let s = 0; s < t.length; s += 1) {
        const a = t.at(s - 1.25), b = t.at(s + 1.25), c = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
        const body = rectPoly(c, Math.atan2(b.z - a.z, b.x - a.x), 4.95, 1.92);
        if (body.some((p) => !world.onRoad(p)) || world.hit(body)) bad.push(`${i} ${c.x.toFixed(0)},${c.z.toFixed(0)}`);
      }
    });
    expect(bad).toEqual([]);
  });
  it('circule sans accrochage ni bouchon, même quand le joueur gêne', () => {
    let far = 0, steps = 0;
    for (const [seed, x, z, theta] of [[1, -14, 65.5, -0.26], [2, -120, -78, -0.52], [3, 50, -30, -2.2]]) {
      const car = new Vehicle(YARIS_15); car.reset({ x, z, theta }, 'R');
      const player = { body: car.body, centre: car.centre, speed: 0, gear: 'R' as const };
      const life = new Life(player, { cars: 20, walkers: 40, seed });
      for (let i = 0; i < 30 * 120; i++) {
        life.update(1 / 30, player);
        for (const c of life.cars) { far += c.speed; steps++; expect(overlapDepth(c.poly, player.body)).toBeLessThanOrEqual(0.001); }
        if (i % 5 === 0) for (const c of life.cars) for (const o of life.cars) if (o !== c) expect(overlapDepth(c.poly, o.poly)).toBeLessThan(0.12);
        if (i % 5 === 0) for (const w of life.walkers) if (!w.cross) expect(world.onRoad(w)).toBe(false);
      }
    }
    console.log('vitesse moyenne', (far / steps).toFixed(2), 'm/s');
    expect(far / steps).toBeGreaterThan(2);
  });
  it('laisse passer toutes les démos, ville garnie', () => {
    for (const def of LEVELS) {
      const s = new Session({ kind: 'level', def }, '15', world);
      s.startDemo();
      for (let i = 0; i < 30 * 90 && s.pilot!.phase !== 'done'; i++) { s.live(1 / 30); for (let k = 0; k < 2; k++) s.step(1 / 60, { wheelTarget: 0, throttle: 0, brake: 0, gear: 'D' }, false); }
      s.sense();
      expect([def.id, s.bumps, s.kerbs, s.report!.inside]).toEqual([def.id, 0, 0, true]);
    }
  });
});
