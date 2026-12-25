import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, Mesh, MeshBasicMaterial, RingGeometry, CircleGeometry, Shape, ShapeGeometry } from 'three';
import { bodyOutline, maxSteer, type CarSpec } from '../core/car-spec.ts';
import { toWorld, dirOf, type V2 } from '../core/geometry.ts';
import { ackermann, advance, wheelCentres, type Pose } from '../core/vehicle.ts';
import type { Slot } from '../city/layout.ts';
import { C } from './palette.ts';

/** Ruban au sol de largeur constante. */
class Ribbon {
  readonly mesh: Mesh;
  private pos: Float32Array;
  private readonly cap: number;
  constructor(cap: number, color: string, opacity: number, y: number, order: number) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 6);
    for (let i = 0; i < cap * 2; i++) this.pos[i * 3 + 1] = y;
    const g = new BufferGeometry(), idx: number[] = [];
    for (let i = 0; i < cap - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const attr = new BufferAttribute(this.pos, 3); attr.setUsage(DynamicDrawUsage);
    g.setAttribute('position', attr); g.setIndex(idx); g.setDrawRange(0, 0);
    this.mesh = new Mesh(g, new MeshBasicMaterial({ color, transparent: true, opacity, side: DoubleSide, depthWrite: false }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = order;
  }
  set(points: V2[], width: number, dash = 0): void {
    const n = Math.min(points.length, this.cap), start = points.length - n;
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const p = points[start + i], a = points[Math.max(0, start + i - 1)], b = points[Math.min(points.length - 1, start + i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      if (i > 0) acc += Math.hypot(p.x - points[start + i - 1].x, p.z - points[start + i - 1].z);
      const w = dash && Math.floor(acc / dash) % 2 ? 0 : width / 2;
      const nx = (-dz / l) * w, nz = (dx / l) * w;
      this.pos[i * 6] = p.x + nx; this.pos[i * 6 + 2] = p.z + nz; this.pos[i * 6 + 3] = p.x - nx; this.pos[i * 6 + 5] = p.z - nz;
    }
    const g = this.mesh.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.setDrawRange(0, Math.max(0, n - 1) * 6);
  }
}

export interface AidFlags { path: boolean; traces: boolean; pivot: boolean }

/**
 * Aides au sol. Orange : ce que balaie l'avant. Bleu : là où passent les roues arrière.
 * C'est la différence entre les deux qui fait comprendre une marche arrière.
 */
export class Aids {
  readonly group = new Group();
  /** Vue conducteur : pas de roues en transparence. */
  inside = false;
  private future: Ribbon[];
  private past: Ribbon[];
  private pastPts: V2[][] = [[], [], [], []];
  private wheels: Mesh[] = [];
  private pivot: Mesh;
  private spokes: Ribbon[];
  private readonly spec: CarSpec;

  constructor(spec: CarSpec) {
    this.spec = spec;
    const front = C.orange, rear = C.blue;
    this.past = [front, front, rear, rear].map((c) => new Ribbon(900, c, 0.38, 0.022, 2));
    this.future = [new Ribbon(80, front, 0.95, 0.034, 4), new Ribbon(80, front, 0.95, 0.034, 4), new Ribbon(80, rear, 0.95, 0.036, 5), new Ribbon(80, rear, 0.95, 0.036, 5)];
    this.spokes = [0, 1, 2].map(() => new Ribbon(2, C.pink, 0.9, 0.04, 6));
    // Roues vues par transparence, pour voir l'angle réel des pneus depuis n'importe quel point de vue.
    const s = new Shape(), a = spec.tyreRadius, b = spec.tyreWidth / 2 + 0.015, r = 0.07;
    s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b);
    const g = new ShapeGeometry(s).rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const m = new Mesh(g, new MeshBasicMaterial({ color: i < 2 ? front : rear, transparent: true, opacity: 0.9, depthTest: false, side: DoubleSide }));
      m.renderOrder = 20; m.position.y = 0.05; this.wheels.push(m); this.group.add(m);
    }
    this.pivot = new Mesh(new RingGeometry(0.16, 0.3, 24).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: C.pink, side: DoubleSide, transparent: true }));
    this.pivot.position.y = 0.045; this.pivot.renderOrder = 7;
    this.group.add(this.pivot, ...this.past.map((r) => r.mesh), ...this.future.map((r) => r.mesh), ...this.spokes.map((r) => r.mesh));
  }
  clear(): void { this.pastPts = [[], [], [], []]; this.past.forEach((p) => p.set([], 0)); }

  update(pose: Pose, steer: number, gear: string, f: AidFlags): void {
    const s = this.spec, w = wheelCentres(s, pose), a = ackermann(s, steer);
    w.forEach((p, i) => {
      const last = this.pastPts[i][this.pastPts[i].length - 1];
      if (!last || Math.hypot(last.x - p.x, last.z - p.z) > 0.09) {
        this.pastPts[i].push(p);
        if (this.pastPts[i].length > 1600) this.pastPts[i].splice(0, 700);
        if (f.traces) this.past[i].set(this.pastPts[i], 0.13);
      }
      const m = this.wheels[i];
      m.position.x = p.x; m.position.z = p.z;
      m.rotation.y = -(pose.theta + (i === 0 ? a.left : i === 1 ? a.right : 0));
      m.visible = f.path && !this.inside;
      this.past[i].mesh.visible = f.traces;
    });
    // Trajectoire à venir, dans le sens du levier.
    const dir = gear === 'R' ? -1 : 1, o = bodyOutline(s);
    const nose = s.wheelbase + s.frontOverhang - 0.16, hw = s.width / 2 - 0.12;
    void o;
    const pts: V2[][] = [[], [], [], []];
    for (let i = 0; i <= 60; i++) {
      const q = advance(s, pose, steer, (dir * i * 6.4) / 60), c = wheelCentres(s, q);
      pts[0].push(toWorld(q, q.theta, nose, -hw)); pts[1].push(toWorld(q, q.theta, nose, hw));
      pts[2].push(c[2]); pts[3].push(c[3]);
    }
    const show = f.path && (gear === 'R' || gear === 'D');
    this.future.forEach((r, i) => { r.mesh.visible = show; if (show) r.set(pts[i], i < 2 ? 0.08 : 0.12, i < 2 ? 0.32 : 0); });

    const turning = f.pivot && Math.abs(steer) > maxSteer(s) * 0.12;
    this.pivot.visible = turning; this.spokes.forEach((r) => { r.mesh.visible = turning; });
    if (turning) {
      const R = s.wheelbase / Math.tan(steer), c = toWorld(pose, pose.theta, 0, R);
      this.pivot.position.x = c.x; this.pivot.position.z = c.z;
      this.spokes[0].set([c, toWorld(pose, pose.theta, 0, 0)], 0.05); this.spokes[1].set([c, w[0]], 0.05); this.spokes[2].set([c, w[1]], 0.05);
    }
  }
  redraw(show: boolean): void { this.past.forEach((r, i) => { if (show) r.set(this.pastPts[i], 0.13); r.mesh.visible = show; }); }
}

/** Place à viser : cadre arrondi qui respire doucement. */
export class SlotMark {
  readonly group = new Group();
  private fill: Mesh;
  private border: Mesh;
  private arrow: Mesh;
  constructor(slot: Slot, noseIn: boolean) {
    const L = slot.length - 0.24, W = slot.width - 0.2;
    const rr = (l: number, w: number, r: number) => { const s = new Shape(), a = l / 2, b = w / 2; s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.quadraticCurveTo(a, -b, a, -b + r); s.lineTo(a, b - r); s.quadraticCurveTo(a, b, a - r, b); s.lineTo(-a + r, b); s.quadraticCurveTo(-a, b, -a, b - r); s.lineTo(-a, -b + r); s.quadraticCurveTo(-a, -b, -a + r, -b); return s; };
    const mat = (o: number) => new MeshBasicMaterial({ color: C.lime, transparent: true, opacity: o, side: DoubleSide, depthWrite: false });
    this.fill = new Mesh(new ShapeGeometry(rr(L, W, 0.3)).rotateX(-Math.PI / 2), mat(0.45));
    const b = rr(L, W, 0.3); b.holes.push(rr(L - 0.26, W - 0.26, 0.2)); this.border = new Mesh(new ShapeGeometry(b).rotateX(-Math.PI / 2), mat(1));
    const ar = new Shape(); ar.moveTo(0.75, 0); ar.lineTo(-0.1, 0.62); ar.lineTo(-0.1, 0.24); ar.lineTo(-0.75, 0.24); ar.lineTo(-0.75, -0.24); ar.lineTo(-0.1, -0.24); ar.lineTo(-0.1, -0.62); ar.closePath();
    this.arrow = new Mesh(new ShapeGeometry(ar).rotateX(-Math.PI / 2), mat(0.95));
    if (!noseIn) this.arrow.rotation.y = Math.PI;
    this.fill.position.y = 0.016; this.border.position.y = 0.02; this.arrow.position.y = 0.021;
    this.fill.renderOrder = this.border.renderOrder = this.arrow.renderOrder = 1;
    this.group.add(this.fill, this.border, this.arrow);
    this.group.position.set(slot.c.x, 0, slot.c.z); this.group.rotation.y = -slot.theta;
  }
  update(t: number, good: boolean): void {
    const c = good ? C.mint : C.lime;
    for (const m of [this.border, this.arrow]) (m.material as MeshBasicMaterial).color.set(c);
    (this.fill.material as MeshBasicMaterial).color.set(good ? '#c9ffe9' : '#fbffc9');
    (this.fill.material as MeshBasicMaterial).opacity = 0.42 + 0.12 * Math.sin(t * 3);
  }
}

/** Repère à atteindre pendant une leçon. */
export class Beacon {
  readonly group = new Group();
  private ring: Mesh;
  constructor() {
    this.ring = new Mesh(new RingGeometry(0.42, 0.6, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: C.pink, transparent: true, side: DoubleSide, depthTest: false }));
    const dot = new Mesh(new CircleGeometry(0.2, 24).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: C.pink, transparent: true, side: DoubleSide, depthTest: false }));
    this.ring.renderOrder = dot.renderOrder = 18;
    this.group.add(this.ring, dot); this.group.position.y = 0.05; this.group.visible = false;
  }
  show(p: V2 | null): void { this.group.visible = !!p; if (p) { this.group.position.x = p.x; this.group.position.z = p.z; } }
  update(t: number): void { const s = 1 + 0.18 * Math.sin(t * 5); this.ring.scale.set(s, 1, s); }
}
export const ahead = (p: Pose, d: number): V2 => { const u = dirOf(p.theta); return { x: p.x + u.x * d, z: p.z + u.z * d }; };
