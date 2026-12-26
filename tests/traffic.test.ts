import { describe, expect, it } from 'vitest';
import { PARKED, YARIS_15 } from '../src/core/car-spec.ts';
import { dirOf, dist, overlapDepth, polyDist } from '../src/core/geometry.ts';
import { Vehicle } from '../src/core/vehicle.ts';
import { Life, trafficLanes, type PlayerState } from '../src/game/life.ts';

/** Joueur sur une voie, à la position s, dans le sens de la marche. */
function onLane(lane: number, s: number, extra: Partial<PlayerState> = {}): PlayerState {
  const t = trafficLanes()[lane], a = t.at(s), b = t.at(s + 2.5), theta = Math.atan2(b.z - a.z, b.x - a.x);
  const car = new Vehicle(YARIS_15); car.reset({ ...a, theta }, 'D');
  return { body: car.body, centre: car.centre, speed: 0, gear: 'D', theta, blink: 0, ...extra };
}
/** Une seule voiture, arrêtée à gap mètres derrière le joueur. */
function follower(player: PlayerState, lane: number, s: number, gap: number) {
  const life = new Life(player, { cars: 1, walkers: 0, seed: 3 }), c = life.cars[0];
  c.lane = lane; c.s = s - YARIS_15.rearOverhang - gap - PARKED[c.kind].length / 2; c.speed = 0;
  const p = trafficLanes()[lane].at(c.s); c.x = p.x; c.z = p.z;
  life.update(1 / 60, player);
  return { life, c };
}

describe('la circulation', () => {
  it('ne reste jamais bloquée à un carrefour', () => {
    for (const [x, z, seed] of [[-54, -68, 2], [-58, 10, 1], [72, -2, 3], [-88, -98, 2], [-160, -5, 6], [-150, -62, 3]]) {
      const player: PlayerState = { body: [{ x: 900, z: 900 }, { x: 901, z: 900 }, { x: 901, z: 901 }], centre: { x, z }, speed: 0, gear: 'P' };
      const life = new Life(player, { cars: 20, walkers: 40, seed }), still = new Map<object, number>();
      let worst = 0;
      for (let i = 0; i < 30 * 100; i++) {
        life.update(1 / 30, player);
        for (const c of life.cars) { const t = Math.abs(c.speed) < 0.15 ? (still.get(c) ?? 0) + 1 / 30 : 0; still.set(c, t); worst = Math.max(worst, t); }
        if (i % 6 === 0) for (const c of life.cars) for (const o of life.cars) if (o !== c && dist(c, o) < 6) expect(overlapDepth(c.poly, o.poly)).toBeLessThan(0.12);
      }
      expect(worst, `carrefour ${x}, ${z}`).toBeLessThan(30);
    }
  });
  it('laisse la place de manœuvrer quand le joueur met son clignotant', () => {
    for (const blink of [-1, 1] as const) for (const gap of [3, 14]) {
      const player = onLane(0, 60, { blink }), { life, c } = follower(player, 0, 60, gap);
      for (let i = 0; i < 60 * 12; i++) life.update(1 / 60, player);
      const free = polyDist(c.poly, player.body);
      expect(free).toBeGreaterThan(7); expect(free).toBeLessThan(13);
      expect(c.speed).toBeCloseTo(0, 1);
    }
  });
  it('attend pendant toute la manœuvre, puis repart', () => {
    const player = onLane(0, 60, { blink: 1 }), { life, c } = follower(player, 0, 60, 10);
    for (let i = 0; i < 60 * 3; i++) life.update(1 / 60, player);
    // Le joueur est rangé contre le trottoir, clignotant encore allumé.
    const d = dirOf(player.theta!), shift = (p: { x: number; z: number }) => ({ x: p.x - d.z * 2.65, z: p.z + d.x * 2.65 });
    const aside: PlayerState = { ...player, body: player.body.map(shift), centre: shift(player.centre), gear: 'R' };
    for (let i = 0; i < 60 * 5; i++) life.update(1 / 60, aside);
    expect(polyDist(c.poly, aside.body)).toBeGreaterThan(6);
    const s = c.s, off: PlayerState = { ...aside, gear: 'P', blink: 0 };
    for (let i = 0; i < 60 * 8; i++) life.update(1 / 60, off);
    expect(c.s - s).toBeGreaterThan(15);
  });
});
