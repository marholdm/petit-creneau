import { BufferGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type Material } from 'three';
import { PARKED, bodyOutline, roundedOutline, type CarSpec, type ParkedId } from '../core/car-spec.ts';
import type { Poly } from '../core/geometry.ts';
import { Cockpit } from './cockpit.ts';
import { ackermann } from '../core/vehicle.ts';
import { at, ball, box, capsule, cyl, loft, merge, paint, type Station } from './geo.ts';
import { C } from './palette.ts';

interface Shape {
  back: number; front: number; height: number;
  outline: Poly;
  /** Ligne de caisse, base du pare-brise, base du hayon, début et fin du toit. */
  belt: number; hood: number; nose: number; windshield: number; hatch: number; roofBack: number; roofFront: number;
  axles: [number, number]; tyre: number; track: number; tyreW: number;
}

const halfWidth = (o: Poly, x: number): number => {
  let m = 0;
  for (let i = 0; i < o.length; i++) {
    const a = o[i], b = o[(i + 1) % o.length];
    if ((a.x <= x && b.x >= x) || (a.x >= x && b.x <= x)) {
      const t = Math.abs(b.x - a.x) < 1e-6 ? 0 : (x - a.x) / (b.x - a.x);
      m = Math.max(m, Math.abs(a.z + (b.z - a.z) * t), Math.abs(b.x - a.x) < 1e-6 ? Math.max(Math.abs(a.z), Math.abs(b.z)) : 0);
    }
  }
  return m;
};
const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Carrosserie : bas de caisse, vitres, toit. La base suit exactement le contour de collision. */
function shell(s: Shape, detail: number, paintHex: string): { paint: BufferGeometry[]; trim: BufferGeometry[] } {
  const L = s.front - s.back;
  const xs: number[] = [];
  const n = 12 * detail;
  for (let i = 0; i <= n; i++) { const t = i / n; xs.push(s.back + L * (0.5 - 0.5 * Math.cos(Math.PI * t))); }
  xs[0] += 0.012; xs[n] -= 0.012;
  const topAt = (x: number): number => {
    if (x < s.windshield) return s.belt - 0.12 * smooth((s.back + 0.18 - x) / 0.18);
    const t = (x - s.windshield) / (s.front - s.windshield);
    return mix(s.belt, s.hood, Math.min(1, t * 1.25)) - (s.hood - s.nose) * smooth((t - 0.62) / 0.38);
  };
  const y0At = (x: number) => 0.2 + 0.1 * smooth((x - (s.front - 0.35)) / 0.35) + 0.12 * smooth((s.back + 0.3 - x) / 0.3);
  const low: Station[] = xs.map((x) => ({ x, hw: Math.max(0.05, halfWidth(s.outline, x) - 0.015), y0: y0At(x), y1: topAt(x) }));
  const seg = 12 + 8 * detail;
  const body = loft(low, paintHex, { e: 4.4, seg });

  // Pavillon.
  const gx: Station[] = [];
  const hwMax = Math.max(...s.outline.map((p) => p.z));
  const m = 8 * detail;
  for (let i = 0; i <= m; i++) {
    const x = mix(s.hatch, s.windshield + 0.12, i / m);
    const rise = Math.min(smooth((x - s.hatch) / (s.roofBack - s.hatch)) ** 0.8, ((s.windshield + 0.12 - x) / (s.windshield + 0.12 - s.roofFront)) ** 0.85, 1);
    const dome = 0.03 * (1 - ((x - (s.roofBack + s.roofFront) / 2) / ((s.roofFront - s.roofBack) / 2 + 0.5)) ** 2);
    gx.push({ x, hw: hwMax - 0.05 - 0.05 * (1 - rise), y0: s.belt - 0.3, y1: Math.max(s.belt - 0.05, mix(s.belt - 0.04, s.height - 0.03, rise) + dome) });
  }
  const glass = loft(gx, C.glass, { e: 5, seg, taper: 0.17 });
  const roofSt = gx.filter((g) => g.y1 > s.height - 0.16);
  const roof = loft(roofSt, paintHex, { e: 5, seg: 10 + 4 * detail, taper: 0.17, a0: 38, a1: 142, grow: 0.022 });
  const pillar = (x: number, w: number): BufferGeometry => {
    const st = [x - w / 2, x + w / 2].map((q) => {
      let k = 0; while (k < gx.length - 2 && gx[k + 1].x < q) k++;
      const t = (q - gx[k].x) / (gx[k + 1].x - gx[k].x);
      return { x: q, hw: mix(gx[k].hw, gx[k + 1].hw, t), y0: gx[k].y0, y1: mix(gx[k].y1, gx[k + 1].y1, t) };
    });
    return loft(st, paintHex, { e: 5, seg: 12 + 4 * detail, taper: 0.17, a0: -5, a1: 185, grow: 0.016 });
  };
  const paints = [body, roof, pillar(mix(s.roofBack, s.roofFront, 0.48), 0.09), pillar(s.roofBack - 0.08, 0.3)];

  const trim: BufferGeometry[] = [glass];
  // Bas de caisse sombre.
  trim.push(loft(low.filter((q) => q.x > s.back + 0.1 && q.x < s.front - 0.1).map((q) => ({ x: q.x, hw: q.hw - 0.03, y0: 0.16, y1: 0.42 })), C.ink, { e: 6, seg: 12 }));
  for (const ax of s.axles) for (const sd of [-1, 1]) {
    const hw = halfWidth(s.outline, ax);
    trim.push(at(paint(cyl(s.tyre + 0.07, s.tyre + 0.07, 0.05, C.ink, 20).rotateX(Math.PI / 2), C.ink), ax, s.tyre + 0.015, sd * (hw - 0.02)));
  }
  return { paint: paints, trim };
}

function face(s: Shape): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const hw = halfWidth(s.outline, s.front - 0.3);
  // Phares tout ronds, bouche en sourire : la bouille de la voiture.
  for (const d of [-1, 1]) {
    out.push(at(ball(0.13, 0.13, 0.16, C.cream, 14), s.front - 0.2, s.nose + 0.02, d * (hw - 0.2)));
    out.push(at(ball(0.06, 0.07, 0.075, C.ink, 10), s.front - 0.105, s.nose + 0.02, d * (hw - 0.2)));
    out.push(at(ball(0.02, 0.025, 0.025, '#ffffff', 8), s.front - 0.05, s.nose + 0.05, d * (hw - 0.2) - 0.02));
  }
  const mouth = capsule(0.055, 0.46, C.ink, 8); mouth.rotateX(Math.PI / 2);
  out.push(at(mouth, s.front - 0.028, s.nose - 0.16, 0));
  return out;
}

/** Rétros vus du dehors. */
const ears = (s: Shape): BufferGeometry[] => [-1, 1].map((d) => at(ball(0.07, 0.075, 0.12, C.ink, 10), s.windshield - 0.2, s.belt + 0.04, d * (Math.max(...s.outline.map((p) => p.z)) + 0.02)));

function wheel(r: number, w: number, detail = 1): BufferGeometry {
  const parts = [cyl(r, r, w, '#2b2757', 14 + 8 * detail), cyl(r * 0.66, r * 0.66, w + 0.012, C.cream, 14 + 6 * detail), cyl(r * 0.2, r * 0.2, w + 0.03, '#8a83c9', 10)];
  if (detail > 0) for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; parts.push(at(cyl(r * 0.13, r * 0.13, w + 0.02, '#b9b3e0', 8), Math.cos(a) * r * 0.43, 0, Math.sin(a) * r * 0.43)); }
  return merge(parts).rotateX(Math.PI / 2);
}

function plateTexture(text: string): CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fffdf6'; g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#3355d8'; g.fillRect(0, 0, 26, 64); g.fillRect(230, 0, 26, 64);
  g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.textAlign = 'center'; g.fillText('F', 13, 52); g.fillText('48', 243, 52);
  g.fillStyle = '#27235f'; g.font = '600 38px "Fredoka Variable", sans-serif'; g.fillText(text, 128, 46);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Retire le dessus de la caisse entre la planche de bord et le hayon. */
function opened(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), keep: number[] = [];
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, up = n.getY(i) + n.getY(i + 1) + n.getY(i + 2);
    if (!(up > 0.75 && x > -0.52 && x < 2)) keep.push(i, i + 1, i + 2);
  }
  const out = g.clone(); out.setIndex(keep);
  return out;
}

export function playerShape(s: CarSpec): Shape {
  return {
    back: -s.rearOverhang, front: s.wheelbase + s.frontOverhang, height: s.height, outline: bodyOutline(s),
    belt: 0.98, hood: 0.86, nose: 0.66, windshield: 2.32, hatch: -0.52, roofBack: 0.0, roofFront: 1.5,
    axles: [0, s.wheelbase], tyre: s.tyreRadius, track: s.frontTrack, tyreW: s.tyreWidth,
  };
}

/** Voiture du joueur : roues avant qui braquent, feux qui s'allument, toit ouvrant pour le conducteur. */
export class PlayerCar {
  readonly group = new Group();
  /** Caisse suspendue : penche au freinage et sur les trottoirs. */
  readonly bodyGroup = new Group();
  readonly seat = new Group();
  readonly cockpit: Cockpit;
  private hatch!: Mesh;
  private closed!: Mesh;
  private ears: Mesh;
  private open!: Mesh;
  private wheels: Group[] = [];
  private spin: Mesh[] = [];
  readonly paintMat: MeshPhysicalMaterial;
  private brakeMat = new MeshBasicMaterial({ color: '#8f2430' });
  private reverseMat = new MeshBasicMaterial({ color: '#cfc9e8' });
  /** Clignotants, à gauche puis à droite. */
  private blinkMats = [0, 1].map(() => new MeshBasicMaterial({ color: '#8f5a35' }));
  private lamps: Mesh[][] = [[], []];
  private roll = 0;
  private lean = { pitch: 0, roll: 0 };
  readonly spec: CarSpec;

  constructor(spec: CarSpec, color: string, env: { trim: Material }) {
    this.spec = spec;
    const s = playerShape(spec);
    this.paintMat = new MeshPhysicalMaterial({ color, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.55 });
    const { paint: p, trim } = shell(s, 2, '#ffffff');
    const bodyMesh = new Mesh(merge(p), this.paintMat);
    const trimMesh = new Mesh(merge([...trim, ...face(s)]), env.trim);
    // Au volant, ceux de l'habitacle les remplacent (cabin.ts).
    this.ears = new Mesh(merge(ears(s)), env.trim);
    bodyMesh.castShadow = trimMesh.castShadow = this.ears.castShadow = true;
    bodyMesh.receiveShadow = true;
    // Vue de l'intérieur : même caisse, ouverte au-dessus de l'habitacle.
    const open = new Mesh(opened(bodyMesh.geometry), this.paintMat); open.receiveShadow = true; open.visible = false;
    this.closed = bodyMesh; this.open = open;
    this.bodyGroup.add(bodyMesh, open, trimMesh, this.ears);
    const hw = halfWidth(s.outline, s.back + 0.2);
    for (const d of [-1, 1]) {
      const tail = new Mesh(ball(0.07, 0.15, 0.1, '#ffffff', 12), this.brakeMat); tail.position.set(s.back + 0.075, 0.82, d * (hw - 0.1));
      const rev = new Mesh(ball(0.05, 0.05, 0.075, '#ffffff', 10), this.reverseMat); rev.position.set(s.back + 0.05, 0.58, d * (hw - 0.14));
      this.bodyGroup.add(tail, rev);
      const i = d > 0 ? 1 : 0, lamp = (x: number, y: number, z: number, r: number) => { const m = new Mesh(ball(r * 0.7, r, r, '#ffffff', 10), this.blinkMats[i]); m.position.set(x, y, z); this.lamps[i].push(m); return m; };
      this.bodyGroup.add(lamp(s.back + 0.08, 0.95, d * (hw - 0.07), 0.075));
      // Masqués au volant avec les rétros, sinon ils dépassent du capot.
      this.ears.add(lamp(s.front - 0.24, s.nose + 0.12, d * (halfWidth(s.outline, s.front - 0.3) - 0.03), 0.075), lamp(s.windshield - 0.14, s.belt + 0.06, d * (Math.max(...s.outline.map((p) => p.z)) + 0.08), 0.07));
    }
    const tex = plateTexture('MH 048 LT');
    for (const [x, r] of [[s.front - 0.005, Math.PI / 2], [s.back + 0.0, -Math.PI / 2]] as const) {
      const pl = new Mesh(new PlaneGeometry(0.52, 0.13), new MeshBasicMaterial({ map: tex }));
      pl.position.set(x + (r > 0 ? 0.012 : -0.012), r > 0 ? 0.34 : 0.52, 0); pl.rotation.y = r; this.bodyGroup.add(pl);
    }
    // Toit ouvrant.
    const rim = new Mesh(box(0.98, 0.05, 0.98, C.ink, 0.024), env.trim); rim.position.set(0.86, s.height + 0.0, -0.18);
    this.hatch = rim;
    this.bodyGroup.add(rim);
    this.seat.position.set(0.86, s.height - 0.02, -0.18);
    this.bodyGroup.add(this.seat);
    // Mat, sinon le soleil fait une grosse tache blanche sur la planche de bord.
    this.cockpit = new Cockpit(spec, new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
    this.bodyGroup.add(this.cockpit.group);
    this.group.add(this.bodyGroup);

    const geo = wheel(spec.tyreRadius, spec.tyreWidth + 0.03);
    const spots: [number, number][] = [[spec.wheelbase, -spec.frontTrack / 2], [spec.wheelbase, spec.frontTrack / 2], [0, -spec.rearTrack / 2], [0, spec.rearTrack / 2]];
    for (const [x, z] of spots) {
      const g = new Group(); g.position.set(x, spec.tyreRadius, z + Math.sign(z) * 0.035);
      const m = new Mesh(geo, env.trim); m.castShadow = true; g.add(m);
      this.wheels.push(g); this.spin.push(m); this.group.add(g);
    }
  }
  /** Vue de l'intérieur : l'habitacle remplace le conducteur et le toit ouvrant. */
  inside(on: boolean): void { this.cockpit.group.visible = on; this.hatch.visible = this.closed.visible = this.ears.visible = !on; this.open.visible = on; this.seat.visible = !on; }
  setColor(hex: string): void { this.paintMat.color.set(hex); }

  /** steer : angle moyen des roues avant ; ds : distance parcourue depuis la dernière image. */
  update(pose: { x: number; z: number; theta: number }, steer: number, ds: number, lights: { brake: boolean; reverse: boolean; blink: number }, kerbs: boolean[], accel: number, dt: number): void {
    this.group.position.set(pose.x, 0, pose.z);
    this.group.rotation.y = -pose.theta;
    const a = ackermann(this.spec, steer);
    this.wheels[0].rotation.y = -a.left;
    this.wheels[1].rotation.y = -a.right;
    this.roll -= ds / this.spec.tyreRadius;
    for (const m of this.spin) m.rotation.z = this.roll;
    this.brakeMat.color.set(lights.brake ? '#ff3b45' : '#a32c3b');
    this.reverseMat.color.set(lights.reverse ? '#ffffff' : '#c3bce0');
    this.blinkMats.forEach((m, i) => { const on = lights.blink === (i ? 1 : -1); m.color.set(on ? '#ffa800' : '#8f5a35'); for (const q of this.lamps[i]) q.scale.setScalar(on ? 1.7 : 1); });
    const h = kerbs.map((k) => (k ? 0.12 : 0));
    this.wheels.forEach((w, i) => { w.position.y += (this.spec.tyreRadius + h[i] - w.position.y) * Math.min(1, dt * 14); });
    const pitch = Math.atan2((h[0] + h[1] - h[2] - h[3]) / 2, this.spec.wheelbase) + Math.max(-0.02, Math.min(0.02, accel * 0.008));
    const roll = Math.atan2((h[0] + h[2] - h[1] - h[3]) / 2, this.spec.frontTrack);
    const k = Math.min(1, dt * 9);
    this.lean.pitch += (pitch - this.lean.pitch) * k; this.lean.roll += (roll - this.lean.roll) * k;
    this.bodyGroup.rotation.z = this.lean.pitch; this.bodyGroup.rotation.x = this.lean.roll;
    this.bodyGroup.position.y += ((h[0] + h[1] + h[2] + h[3]) / 4 - this.bodyGroup.position.y) * k;
  }
}

/** Voitures garées : deux géométries par gabarit (peinture teintable et détails), pour l'instanciation. */
export function parkedGeometry(id: ParkedId): { paint: BufferGeometry; trim: BufferGeometry } {
  const k = PARKED[id];
  const L = k.length, h = k.width / 2;
  const back = -L / 2, front = L / 2;
  const van = id === 'van';
  const ax = [back + L * 0.18, front - L * 0.19] as [number, number];
  const s: Shape = {
    back, front, height: k.height, outline: roundedOutline(back, front, h, van ? 0.35 : 0.55, 0.38, 0.28, 0.26),
    belt: van ? 1.12 : 0.95, hood: van ? 1.0 : 0.84, nose: van ? 0.72 : 0.64,
    windshield: front - (van ? 0.75 : L * 0.27), hatch: back + (van ? 0.04 : 0.1), roofBack: back + (van ? 0.2 : L * 0.17), roofFront: front - (van ? 1.45 : L * 0.5),
    axles: ax, tyre: 0.31, track: k.width - 0.22, tyreW: 0.18,
  };
  const { paint: p, trim } = shell(s, 1, '#ffffff');
  if (van) p.push(at(box(L * 0.56, 0.72, k.width - 0.16, '#ffffff', 0.08), back + L * 0.3, 1.42, 0));
  const w = wheel(0.31, 0.2, 0);
  for (const x of ax) for (const d of [-1, 1]) trim.push(at(w.clone(), x, 0.31, d * (h - 0.1)));
  for (const d of [-1, 1]) trim.push(at(ball(0.06, 0.13, 0.09, '#d8404a', 8), back + 0.06, 0.8, d * (h - 0.22)));
  trim.push(at(box(0.02, 0.12, 0.5, '#fffdf6'), back + 0.02, 0.5, 0), at(box(0.02, 0.12, 0.5, '#fffdf6'), front - 0.02, 0.34, 0));
  return { paint: merge(p), trim: merge([...trim, ...face(s), ...ears(s)]) };
}

export const trimMaterial = (): MeshStandardMaterial => new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, envMapIntensity: 0.6 });
