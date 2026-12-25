import { describe, expect, it } from 'vitest';
import { YARIS_15, YARIS_16, bodyOutline, maxSteer, maxWheelDeg, minRearRadius, oneShotGap } from '../src/core/car-spec.ts';
import { Vehicle, ackermann, advance, wheelCentres } from '../src/core/vehicle.ts';
import { deg } from '../src/core/geometry.ts';

const open = { hit: () => null, onRoad: () => true };
const tuning = { maxSpeed: 2, creep: false };

describe('cotes de la Yaris 3 hybride', () => {
  it('a des longueurs cohérentes', () => {
    for (const s of [YARIS_15, YARIS_16]) expect(s.frontOverhang + s.wheelbase + s.rearOverhang).toBeCloseTo(s.length, 3);
  });
  it('retrouve la démultiplication annoncée par Toyota (13,0:1)', () => {
    expect(maxWheelDeg(YARIS_15) / deg(maxSteer(YARIS_15))).toBeCloseTo(13.0, 1);
  });
  it('retrouve le diamètre de braquage hors tout (10,2 m) à 10 cm près', () => {
    const R = minRearRadius(YARIS_15);
    const far = Math.max(...bodyOutline(YARIS_15).map((p) => Math.hypot(p.x, p.z + R)));
    expect(Math.abs(far * 2 - 10.2)).toBeLessThan(0.1);
  });
  it('ne peut pas faire un créneau en un seul recul sous environ 5,1 m', () => {
    expect(oneShotGap(YARIS_15)).toBeGreaterThan(5.05);
    expect(oneShotGap(YARIS_15)).toBeLessThan(5.25);
  });
});

describe('comportement de la voiture', () => {
  it('boucle un cercle de 9,6 m volant à fond', () => {
    const car = new Vehicle(YARIS_15);
    car.reset({ x: 0, z: 0, theta: 0 }, 'D');
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < 60 * 40; i++) {
      car.step(1 / 60, { wheelTarget: 9999, throttle: 1, brake: 0 }, open, tuning);
      if (car.wheelDeg < car.wheelMax) { car.pose = { x: 0, z: 0, theta: 0 }; continue; }
      const fl = wheelCentres(YARIS_15, car.pose)[0];
      minZ = Math.min(minZ, fl.z); maxZ = Math.max(maxZ, fl.z);
    }
    expect(maxZ - minZ).toBeCloseTo(9.6, 1);
  });
  it('recule volant à gauche : l\'arrière part à gauche, le nez à droite', () => {
    const p = advance(YARIS_15, { x: 0, z: 0, theta: 0 }, -maxSteer(YARIS_15), -2);
    expect(p.z).toBeLessThan(0); // gauche
    expect(p.theta).toBeGreaterThan(0); // le nez pivote à droite
  });
  it('revient au point de départ en refaisant le chemin inverse', () => {
    let p = { x: 3, z: -2, theta: 0.7 };
    p = advance(YARIS_15, p, 0.5, -3);
    p = advance(YARIS_15, p, 0.5, 3);
    expect(p.x).toBeCloseTo(3, 9); expect(p.z).toBeCloseTo(-2, 9); expect(p.theta).toBeCloseTo(0.7, 9);
  });
  it('braque plus la roue intérieure que l\'extérieure', () => {
    const a = ackermann(YARIS_15, maxSteer(YARIS_15));
    expect(a.right).toBeGreaterThan(a.left);
    expect(a.left).toBeGreaterThan(0);
  });
  it('s\'arrête contre un obstacle sans le traverser', () => {
    const car = new Vehicle(YARIS_15);
    car.reset({ x: 0, z: 0, theta: 0 }, 'D');
    const wall = { hit: (b: { x: number; z: number }[]) => (b.some((p) => p.x > 5) ? { tag: 'mur', at: { x: 5, z: 0 } } : null), onRoad: () => true };
    let bumps = 0;
    for (let i = 0; i < 600; i++) bumps += car.step(1 / 60, { wheelTarget: 0, throttle: 1, brake: 0 }, wall, tuning).filter((e) => e.type === 'bump').length;
    expect(bumps).toBe(1);
    expect(Math.max(...car.body.map((p) => p.x))).toBeLessThanOrEqual(5);
  });
});
