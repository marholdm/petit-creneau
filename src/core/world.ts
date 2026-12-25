import { bounds, boxesTouch, inRings, overlapDepth, RingIndex, type Box, type Poly, type V2 } from './geometry.ts';
import type { Surroundings } from './vehicle.ts';
import type { Obstacle } from '../city/layout.ts';

/** Collisions : obstacles rangés dans une grille pour ne tester que les voisins. */
export class World implements Surroundings {
  private grid = new Map<number, Obstacle[]>();
  private dynamic: Obstacle[] = [];
  private moving: Obstacle[] = [];
  private roadIdx: RingIndex;
  private static CELL = 8;

  constructor(obstacles: Obstacle[], road: Poly[]) {
    this.roadIdx = new RingIndex(road);
    for (const o of obstacles) this.each(o.box, (k) => { const l = this.grid.get(k); if (l) l.push(o); else this.grid.set(k, [o]); });
  }
  private each(b: Box, f: (k: number) => void): void {
    const C = World.CELL;
    for (let i = Math.floor(b.minX / C); i <= Math.floor(b.maxX / C); i++)
      for (let j = Math.floor(b.minZ / C); j <= Math.floor(b.maxZ / C); j++) f(i * 4096 + j);
  }
  /** Obstacles propres au niveau en cours (voitures garées, cônes…). */
  setDynamic(list: Obstacle[]): void { this.dynamic = list; this.moving = []; }
  /** Voitures qui roulent et passants. */
  setMoving(list: Obstacle[]): void { this.moving = list; }

  near(box: Box): Obstacle[] {
    const out = new Set<Obstacle>();
    this.each(box, (k) => { for (const o of this.grid.get(k) ?? []) if (boxesTouch(o.box, box)) out.add(o); });
    for (const o of this.dynamic) if (boxesTouch(o.box, box)) out.add(o);
    for (const o of this.moving) if (boxesTouch(o.box, box)) out.add(o);
    return [...out];
  }
  hit(body: Poly): { tag: string; at: V2 } | null {
    const box = bounds(body);
    for (const o of this.near(box)) {
      if (overlapDepth(body, o.poly) > 0) return { tag: o.tag, at: contact(body, o.poly) };
    }
    return null;
  }
  onRoad(p: V2): boolean { return this.roadIdx.has(p); }
}

function contact(a: Poly, b: Poly): V2 {
  const pts = [...a.filter((p) => inRings(p, [b])), ...b.filter((p) => inRings(p, [a]))];
  const use = pts.length ? pts : a;
  let x = 0, z = 0;
  for (const p of use) { x += p.x; z += p.z; }
  return { x: x / use.length, z: z / use.length };
}
