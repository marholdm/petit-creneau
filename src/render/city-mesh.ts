import {
  BufferGeometry, CanvasTexture, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, DynamicDrawUsage,
  type Material,
} from 'three';
import { add, angleOf, bounds, dist, mul, norm, pointSegDist, right, rng, sub, v, type V2 } from '../core/geometry.ts';
import { baySlots, cityLayout, onStrip, stripFrame, type House, type ParkedCar } from '../city/layout.ts';
import { CATHEDRAL, ROUNDABOUT, SQUARE, STRIPS, WORLD, ZEBRAS, zebraFrame } from '../city/plan.ts';
import { PARKED, type ParkedId } from '../core/car-spec.ts';
import { ANIMALS, fullGeometry, headGeometry } from './animals.ts';
import type { Life } from '../game/life.ts';
import { parkedGeometry } from './car-mesh.ts';
import { cutDepth, withCutaway } from './cutaway.ts';
import { at, ball, box, compose, cone, cyl, flat, groundShade, merge, owner, paint, slab } from './geo.ts';
import { C, CARS, ROOFS, SHUTTERS, WALLS } from './palette.ts';

const SHOPS = ['Boulangerie', 'Fromages', 'Librairie', 'Café', 'Fleurs', 'Aligot', 'Vélos', 'Musique', 'Miel', 'Laine', 'Jouets', 'Thé'];

const CAR_COLORS = CARS.map((c) => new Color(c));

/**
 * Les instances sont rangées de la plus proche à la plus lointaine : la passe d'ombre s'arrête
 * aux premières, celles dont l'ombre peut se voir.
 */
const shaded = new WeakMap<InstancedMesh, number>();
function nearShade(q: InstancedMesh): void {
  let all = 0;
  q.onBeforeShadow = () => { all = q.count; q.count = Math.min(all, shaded.get(q) ?? all); };
  q.onAfterShadow = () => { q.count = all; };
}
/** Au-delà (m), les passants sont dessinés avec moins de détails. */
const FINE = 22;

/** Instances visibles seulement autour de la caméra : léger même sur téléphone. */
export class Field {
  readonly mesh: InstancedMesh;
  private near: number[] = [];
  private readonly items: { m: Matrix4; x: number; z: number; color?: Color }[];
  constructor(geo: BufferGeometry, mat: Material, items: { m: Matrix4; x: number; z: number; color?: Color }[], cap: number, shadow = true) {
    this.items = items;
    this.mesh = new InstancedMesh(geo, mat, Math.max(1, Math.min(cap, items.length || 1)));
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = shadow; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0; nearShade(this.mesh);
    if (items.some((i) => i.color)) this.mesh.setColorAt(0, new Color('#fff'));
  }
  update(f: V2, radius: number, shade: number): void {
    this.near = [];
    const cap = this.mesh.instanceMatrix.count;
    this.items.forEach((it, i) => { if (Math.abs(it.x - f.x) < radius && Math.abs(it.z - f.z) < radius && this.near.length < cap) this.near.push(i); });
    const far = (i: number) => dist(this.items[i], f);
    this.near.sort((a, b) => far(a) - far(b));
    const n = this.near.findIndex((i) => far(i) > shade); shaded.set(this.mesh, n < 0 ? this.near.length : n);
    this.near.forEach((i, k) => { this.mesh.setMatrixAt(k, this.items[i].m); const c = this.items[i].color; if (c) this.mesh.setColorAt(k, c); });
    this.mesh.count = this.near.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

function tileTexture(kind: 'pave' | 'cobble' | 'grass'): CanvasTexture {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!, r = rng(kind.length * 99);
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  if (kind === 'pave') {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = `rgba(150,90,120,${0.02 + r() * 0.05})`; g.fillRect(i * 64, j * 64, 64, 64); }
    g.strokeStyle = 'rgba(160,95,110,.2)'; g.lineWidth = 2.5;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, S); g.moveTo(0, i * 64); g.lineTo(S, i * 64); g.stroke(); }
  } else if (kind === 'cobble') {
    for (let j = 0; j < 8; j++) for (let i = -1; i < 6; i++) { const x = i * 48 + (j % 2) * 24, y = j * 32; g.fillStyle = `rgba(90,60,130,${0.03 + r() * 0.1})`; g.beginPath(); g.roundRect(x + 2, y + 2, 44, 28, 9); g.fill(); }
  } else for (let i = 0; i < 90; i++) { g.fillStyle = r() < 0.5 ? 'rgba(80,140,40,.13)' : 'rgba(255,255,200,.2)'; g.beginPath(); g.ellipse(r() * S, r() * S, 5 + r() * 9, 3 + r() * 5, r() * 3, 0, 7); g.fill(); }
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function planarUV(g: BufferGeometry, size: number): BufferGeometry {
  const p = g.getAttribute('position'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / size; uv[i * 2 + 1] = p.getZ(i) / size; }
  g.setAttribute('uv', new (p.constructor as never as new (a: Float32Array, n: number) => typeof p)(uv, 2));
  return g;
}

/** Rez-de-chaussée meublé, façon maison de poupée. Tout tient sous un mètre. */
function interior(r: () => number, d: number, w: number): BufferGeometry[] {
  const g: BufferGeometry[] = [], y = 0.47, pick = (a: string[]) => a[Math.floor(r() * a.length)];
  if (r() < 0.5) {
    const n = Math.max(3, Math.round(w / 1.1)), m = Math.max(3, Math.round(d / 1.1));
    const [a, b] = r() < 0.5 ? ['#f2f0c4', '#cfe07a'] : ['#fff0e0', '#cfc6f2'];
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) g.push(flat(-d / 2 + (d / m) * (i + 0.5), -w / 2 + (w / n) * (j + 0.5), 0, d / m, w / n, y, (i + j) % 2 ? a : b));
  } else {
    const n = Math.round(w / 0.5);
    for (let j = 0; j < n; j++) g.push(flat(0, -w / 2 + (w / n) * (j + 0.5), 0, d, w / n, y, ['#e2a56c', '#dc9c62', '#e8b07a'][Math.floor(r() * 3)]));
  }
  const put = (q: BufferGeometry, x: number, h: number, z: number) => g.push(at(q, x, y + h, z));
  const sofa = pick(['#ff8fbf', '#5f74d8', '#4fd1a5', '#ff7a3d']), k = r() < 0.5 ? 1 : -1;
  // Coin salon.
  put(cyl(1.15, 1.15, 0.02, pick(['#ffd9e6', '#d9d2f5', '#fff3df']), 18), d * 0.17, 0.02, k * w * 0.2);
  put(box(0.75, 0.3, 1.7, sofa, 0.08), d * 0.17 - 1.1, 0.2, k * w * 0.2); put(box(0.22, 0.5, 1.7, sofa, 0.08), d * 0.17 - 1.4, 0.3, k * w * 0.2);
  put(cyl(0.4, 0.4, 0.07, C.cream, 14), d * 0.17, 0.32, k * w * 0.2); put(cyl(0.05, 0.05, 0.3, C.ink, 6), d * 0.17, 0.15, k * w * 0.2);
  // Lit.
  put(box(1.95, 0.28, 1.25, C.wood, 0.05), -d / 2 + 1.15, 0.16, -k * (w / 2 - 0.85)); put(box(1.45, 0.16, 1.27, pick(['#7fd9f2', '#e6f25c', '#ffb0d0']), 0.07), -d / 2 + 1.42, 0.35, -k * (w / 2 - 0.85)); put(box(0.36, 0.14, 0.8, '#ffffff', 0.06), -d / 2 + 0.45, 0.37, -k * (w / 2 - 0.85));
  // Cuisine.
  put(box(0.6, 0.48, 1.5, C.cream, 0.03), d / 2 - 0.42, 0.24, -k * w * 0.22); put(box(0.6, 0.5, 0.62, pick(['#e6f25c', '#ff7a3d', '#4fd1a5']), 0.05), d / 2 - 0.42, 0.25, -k * w * 0.22 + 1.1);
  return g;
}

/** Maison : façade vers +x, largeur en z. */
function house(h: House): { solid: BufferGeometry; sign: { x: number; y: number; z: number; w: number; name: number } | null } {
  const r = rng(h.style), g: BufferGeometry[] = [];
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const wall = pick(WALLS), shutter = pick(SHUTTERS), roof = pick(ROOFS);
  const fh = 2.75, H = h.floors * fh + 0.35, d = h.d, w = h.w;
  g.push(groundShade(at(box(d, H, w, wall), 0, H / 2, 0), 2.4, 0.78));
  g.push(...interior(r, d - 0.5, w - 0.5)); // visible quand la maison est coupée
  g.push(at(box(d + 0.1, 0.45, w + 0.1, C.stoneDark), 0, 0.225, 0));
  // Toit à deux pentes, faîtage parallèle à la rue.
  const rh = 1.5 + r() * 0.9, o = 0.35, hx = d / 2 + o, hz = w / 2 + 0.12;
  const roofG = new BufferGeometry();
  const V = [[hx, 0, -hz], [hx, 0, hz], [0, rh, hz], [0, rh, -hz], [-hx, 0, -hz], [-hx, 0, hz]];
  const tri = [0, 2, 1, 0, 3, 2, 4, 5, 2, 4, 2, 3, 0, 4, 3, 1, 2, 5, 0, 1, 5, 0, 5, 4];
  const arr = new Float32Array(tri.flatMap((i) => V[i]));
  roofG.setAttribute('position', new (box(1, 1, 1, '#fff').getAttribute('position').constructor as never as new (a: Float32Array, n: number) => never)(arr, 3));
  roofG.computeVertexNormals();
  g.push(at(paint(roofG, roof), 0, H - 0.05, 0));
  if (r() < 0.75) g.push(at(box(0.55, 1.1, 0.7, C.stone), -d * 0.16, H + rh * 0.75, (r() - 0.5) * w * 0.5), at(box(0.65, 0.14, 0.8, C.slate), -d * 0.16, H + rh * 0.75 + 0.6, 0));
  const cols = Math.max(2, Math.round(w / 2.3)), step = w / cols;
  const win = (x: number, y: number, z: number, s: number, shut: boolean) => {
    g.push(at(box(0.08, 1.42, 1.0, C.cream), x, y, z), at(box(0.1, 1.2, 0.78, '#4b56b8'), x + s * 0.005, y, z), at(box(0.12, 0.08, 1.14, C.cream), x + s * 0.03, y - 0.74, z));
    g.push(at(box(0.115, 0.5, 0.24, '#8fa6ea'), x + s * 0.002, y + 0.22, z - 0.16));
    if (shut) for (const k of [-1, 1]) g.push(at(box(0.1, 1.36, 0.42, shutter), x + s * 0.03, y, z + k * 0.75));
  };
  const shop = h.kind === 'shop';
  for (let f = 0; f < h.floors; f++) for (let c = 0; c < cols; c++) {
    const z = -w / 2 + step * (c + 0.5), y = f * fh + 1.75;
    if (f > 0 || (!shop && c !== Math.floor(cols / 2))) win(d / 2, y, z, 1, step > 2.05);
    if (f > 0) win(-d / 2, y, z, -1, false);
  }
  let sign = null;
  if (shop) {
    g.push(at(box(0.14, 1.75, w - 1.0, '#4b56b8'), d / 2, 1.25, 0), at(box(0.12, 2.1, w - 0.7, C.cream), d / 2 - 0.01, 1.32, 0));
    // Store rayé.
    const n = Math.max(5, Math.round((w - 0.6) / 0.55)), sw = (w - 0.6) / n;
    for (let i = 0; i < n; i++) { const a = box(1.15, 0.07, sw, i % 2 ? C.cream : shutter); a.rotateZ(-0.42); g.push(at(a, d / 2 + 0.5, 2.42, -w / 2 + 0.3 + sw * (i + 0.5))); }
    g.push(at(box(0.12, 0.62, w - 0.8, shutter), d / 2 + 0.02, 3.0, 0));
    sign = { x: d / 2 + 0.09, y: 3.0, z: 0, w: Math.min(w - 1, 3.8), name: Math.floor(r() * SHOPS.length) };
  } else {
    const z = -w / 2 + step * (Math.floor(cols / 2) + 0.5);
    g.push(at(box(0.12, 2.2, 1.15, C.cream), d / 2, 1.4, z), at(box(0.14, 2.0, 0.92, shutter), d / 2 + 0.01, 1.3, z), at(box(0.7, 0.2, 1.3, C.stone), d / 2 + 0.3, 0.12, z));
    if (r() < 0.5) for (const k of [-1, 1]) g.push(at(ball(0.24, 0.26, 0.24, '#59b36a', 8), d / 2 + 0.35, 0.72, z + k * 0.95), at(cyl(0.2, 0.15, 0.4, C.orange, 8), d / 2 + 0.35, 0.36, z + k * 0.95));
  }
  return { solid: merge(g), sign };
}

/** Cathédrale : deux clochers inégaux à l'ouest, nef, contreforts et rosace. */
function cathedral(): BufferGeometry {
  const g: BufferGeometry[] = [], L = CATHEDRAL.length, W = CATHEDRAL.width, st = '#ead6c8', st2 = '#d6bdb6';
  g.push(groundShade(at(box(L - 5, 9, W * 0.62, st), 1.5, 4.5, 0), 4, 0.8), at(box(L - 4, 0.5, W, C.stoneDark), 1, 0.25, 0));
  g.push(groundShade(at(box(L - 6, 5, W - 0.6, st), 1.5, 2.5, 0), 3, 0.8));
  const nave = new CylShape(L - 4.6, W * 0.62 + 0.7, 3.4); g.push(at(paint(nave.g, C.slate), 1.6, 9, 0));
  for (const s of [-1, 1]) {
    const low = box(L - 6, 0.3, 2.6, '#6f72bd'); low.rotateX(s * 0.45); g.push(at(low, 1.5, 5.5, s * (W / 2 - 1.4)));
    for (let i = 0; i < 6; i++) {
      const x = -6 + i * 3.1;
      g.push(at(box(0.7, 6.6, 1.0, st2), x, 3.3, s * (W / 2)), at(cone(0.5, 1.2, st2, 4), x, 7.2, s * (W / 2)));
      if (i < 5) g.push(at(box(1.1, 2.4, 0.16, '#5661c4'), x + 1.55, 2.9, s * (W / 2 - 0.28)), at(ball(0.55, 0.6, 0.08, '#5661c4', 10), x + 1.55, 4.1, s * (W / 2 - 0.28)), at(box(1.0, 1.7, 0.16, '#5661c4'), x + 1.55, 7.6, s * (W * 0.31 + 0.02)));
    }
  }
  g.push(at(cyl(W * 0.33, W * 0.33, 8, st, 10), L / 2 - 2, 4, 0), at(cone(W * 0.36, 3.2, C.slate, 10), L / 2 - 2, 9.6, 0));
  const tower = (z: number, h: number, w: number, fancy: boolean) => {
    const x = -L / 2 + 2.4;
    g.push(groundShade(at(box(w, h, w, st), x, h / 2, z), 4, 0.8));
    for (const a of [-1, 1]) for (const b of [-1, 1]) g.push(at(box(0.7, h * 0.94, 0.7, st2), x + (a * w) / 2, h * 0.47, z + (b * w) / 2), at(cone(0.45, 2.2, st2, 4), x + (a * w) / 2, h + 0.9, z + (b * w) / 2));
    for (let k = 0; k < Math.floor((h - 7) / 3.4); k++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const o of [-0.7, 0.7])
      g.push(at(dx ? box(0.14, 2.1, 0.7, '#5661c4') : box(0.7, 2.1, 0.14, '#5661c4'), x + dx * (w / 2 + 0.01) + (dz ? o : 0), 8.4 + k * 3.4, z + dz * (w / 2 + 0.01) + (dx ? o : 0)));
    for (let y = 6.6; y < h; y += 3.4) g.push(at(box(w + 0.35, 0.28, w + 0.35, st2), x, y, z));
    if (fancy) g.push(at(cyl(w * 0.34, w * 0.44, 3, st, 8), x, h + 1.5, z), at(cone(w * 0.36, 6.6, st2, 8), x, h + 6, z));
    else g.push(at(cone(w * 0.62, 3, C.slate, 4).rotateY(Math.PI / 4), x, h + 1.5, z));
    g.push(at(ball(0.18, 0.18, 0.18, '#ffd23f', 8), x, h + (fancy ? 9.4 : 3.1), z));
  };
  tower(-3.9, 21, 4.3, true);
  tower(3.9, 14.5, 4.1, false);
  g.push(at(box(0.3, 3.2, 2.1, '#8a5b46'), -L / 2 + 1.7, 1.9, 0), at(ball(0.12, 1.05, 1.05, '#5661c4', 16), -L / 2 + 1.75, 6.4, 0), at(ball(0.16, 0.45, 0.45, '#ff8fbf', 12), -L / 2 + 1.72, 6.4, 0));
  return merge(g);
}
class CylShape { g: BufferGeometry; constructor(l: number, w: number, h: number) {
  const g = new BufferGeometry(), a = l / 2, b = w / 2;
  const V = [[a, 0, -b], [a, 0, b], [a, h, 0], [-a, 0, -b], [-a, 0, b], [-a, h, 0]];
  const t = [0, 2, 1, 3, 4, 5, 1, 2, 5, 1, 5, 4, 0, 3, 5, 0, 5, 2];
  g.setAttribute('position', new (box(1, 1, 1, '#fff').getAttribute('position').constructor as never as new (a: Float32Array, n: number) => never)(new Float32Array(t.flatMap((i) => V[i])), 3));
  g.computeVertexNormals(); this.g = g;
} }

function markings(): BufferGeometry {
  const L = cityLayout(), out: BufferGeometry[] = [], y = 0.012;
  const lines = L.roadLines;
  const zebras: V2[] = [];
  for (const z of ZEBRAS) {
    const f = zebraFrame(z);
    zebras.push(f.p);
    for (let q = -f.hw + 0.35; q < f.hw - 0.2; q += 0.85) { const c = add(f.p, mul(f.n, q)); out.push(flat(c.x, c.z, angleOf(f.d), 2.4, 0.45, y, C.line)); }
  }
  const clear = (p: V2, id: string) => zebras.every((q) => dist(p, q) > 2.4) && lines.every(({ road, line }) => road.id === id || !near(p, line, !!road.closed, road.hw + 2.2)) && dist(p, ROUNDABOUT.c) > ROUNDABOUT.r + 5;
  for (const { road, line } of lines) {
    if (road.noLine) continue;
    const pts = road.closed ? [...line, line[0]] : line;
    let acc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], l = dist(a, b), d = norm(sub(b, a));
      for (let t = 0; t < l; t += 0.5) {
        if (Math.floor((acc + t) / 1.5) % 3 !== 0) continue;
        const p = add(a, mul(d, Math.min(l, t + 0.25)));
        if (clear(p, road.id)) out.push(flat(p.x, p.z, angleOf(d), 0.52, 0.13, y, C.line));
      }
      acc += l;
    }
  }
  for (const s of STRIPS) {
    const f = stripFrame(s.id), th = angleOf(f.d);
    if (s.kind === 'parallel') {
      for (let t = s.from; t < s.to - 0.3; t += 1.1) { const p = onStrip(f, t + 0.3, f.road.hw); out.push(flat(p.x, p.z, th, 0.6, 0.1, y, C.line)); }
      for (const e of [s.from + 0.05, s.to - 0.05]) { const p = onStrip(f, e, f.kerb - f.depth / 2); out.push(flat(p.x, p.z, th + Math.PI / 2, f.depth, 0.1, y, C.line)); }
    } else {
      const slots = baySlots(f);
      slots.forEach((b, i) => {
        const side = right({ x: Math.cos(b.theta), z: Math.sin(b.theta) });
        for (const k of i === slots.length - 1 ? [-1, 1] : [-1]) { const q = add(b.c, mul(side, (k * b.width) / 2 * (s.kind === 'epi' ? -1 : 1) * 1)); out.push(flat(q.x, q.z, b.theta, b.length, 0.1, y, C.line)); }
        if (i === 0 || i === slots.length - 1) for (const k of [-1, 1]) { const q = add(b.c, mul(side, (k * b.width) / 2)); out.push(flat(q.x, q.z, b.theta, b.length, 0.1, y, C.line)); }
      });
    }
  }
  // Damier de la place Urbain V.
  const ch: BufferGeometry[] = out;
  for (let x = SQUARE.minX + 3, i = 0; x < SQUARE.maxX - 1; x += 2, i++) for (let z = SQUARE.minZ + 4, j = 0; z < SQUARE.maxZ - 4; z += 2, j++) ch.push(flat(x, z, 0, 2, 2, 0.128, (i + j) % 2 ? '#fff0dc' : '#d9cdf4'));
  return merge(out);
}
function near(p: V2, line: V2[], closed: boolean, r: number): boolean {
  for (let i = 0; i < line.length - (closed ? 0 : 1); i++) if (pointSegDist(p, line[i], line[(i + 1) % line.length]) < r) return true;
  return false;
}

export class CityMesh {
  readonly group = new Group();
  private fields: Field[] = [];
  private carFields: Field[] = [];
  private walkers: InstancedMesh[] = [];
  private farWalkers: InstancedMesh[] = [];
  private traffic = new Map<ParkedId, [InstancedMesh, InstancedMesh]>();
  private drivers: InstancedMesh[] = [];
  /** Passants et voitures à dessiner. */
  life: Life | null = null;
  private carGeo = new Map<ParkedId, ReturnType<typeof parkedGeometry>>();
  private water: Mesh[] = [];
  private lastFocus = v(1e9, 0);
  private readonly mats: { body: Material; trim: Material; flat: MeshLambertMaterial; cut: MeshLambertMaterial };

  constructor(mats: { body: Material; trim: Material }) {
    const flatMat = new MeshLambertMaterial({ vertexColors: true });
    const cutMat = withCutaway(new MeshLambertMaterial({ vertexColors: true, side: 2 }));
    this.mats = { ...mats, flat: flatMat, cut: cutMat };
    const L = cityLayout();
    const depth = cutDepth();

    // Sols.
    const addFlat = (g: BufferGeometry, m: Material = flatMat) => { const q = new Mesh(g, m); q.receiveShadow = true; this.group.add(q); return q; };
    addFlat(slab(L.roadRegions, 0, 0, C.road, C.road));
    const old = slab(L.oldTown, 0, 0, C.roadOld, C.roadOld); old.translate(0, 0.006, 0);
    addFlat(planarUV(old, 3.2), new MeshLambertMaterial({ vertexColors: true, map: tileTexture('cobble') }));
    addFlat(slab(L.kerb, -0.4, 0.135, C.kerb, '#ded0dc'));
    const paveMat = new MeshLambertMaterial({ vertexColors: true, map: tileTexture('pave') });
    addFlat(planarUV(slab(L.pavement, -1.7, 0.12, C.pave, C.stoneDark), 4), paveMat);
    addFlat(planarUV(slab(L.paved, -1.7, 0.12, C.paved, C.stoneDark), 5), paveMat);
    addFlat(planarUV(slab(L.grass, -1.7, 0.12, C.grass, '#9b86a6'), 9), new MeshLambertMaterial({ vertexColors: true, map: tileTexture('grass') }));
    addFlat(markings());
    const w = 700;
    const far = new Mesh(new PlaneGeometry(w, w).rotateX(-Math.PI / 2), new MeshLambertMaterial({ color: C.grass2 })); far.position.set(-56, -1.75, -25); this.group.add(far);
    const river = new Mesh(slab(L.river, 0, 0, C.water, C.water), new MeshLambertMaterial({ vertexColors: true })); river.position.y = -1.15; river.receiveShadow = true; this.group.add(river);

    // Reflets qui filent sur le Lot.
    const r = rng(7), foam: BufferGeometry[] = [];
    for (const reg of L.river) { const b = bounds(reg.outer); for (let i = 0; i < 260; i++) { const p = v(b.minX + r() * (b.maxX - b.minX), b.minZ + r() * (b.maxZ - b.minZ)); if (!insideRegion(p, reg.outer)) continue; let best = 0, bd = 1e9; reg.outer.forEach((q, k) => { const dd = dist(p, q); if (dd < bd) { bd = dd; best = k; } }); const a = reg.outer[best], c = reg.outer[(best + 1) % reg.outer.length]; foam.push(flat(p.x, p.z, angleOf(sub(c, a)), 0.9 + r() * 1.6, 0.12, -1.13, C.foam)); } }
    if (foam.length) { const m = new Mesh(merge(foam), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75 })); this.water.push(m); this.group.add(m); }

    // Parapets.
    const wall = L.parapets.map(([a, b]) => { const g = box(dist(a, b) + 0.16, 0.62, 0.32, C.stone); g.rotateY(-angleOf(sub(b, a))); return at(g, (a.x + b.x) / 2, 0.38, (a.z + b.z) / 2); });
    if (wall.length) { const m = new Mesh(merge(wall), flatMat); m.castShadow = m.receiveShadow = true; this.group.add(m); }

    // Maisons, regroupées par quartiers pour ne dessiner que ce qui est à l'écran.
    const cells = new Map<string, BufferGeometry[]>();
    const signs: { m: Matrix4; name: number; w: number; own: [number, number, number] }[] = [];
    for (const h of L.houses) {
      const { solid, sign } = house(h);
      solid.rotateY(-h.theta); solid.translate(h.c.x, 0.1, h.c.z);
      const own: [number, number, number] = [h.c.x, h.c.z, h.floors * 2.75 + 2.2];
      owner(solid, ...own);
      const k = `${Math.floor(h.c.x / 38)},${Math.floor(h.c.z / 38)}`;
      cells.set(k, [...(cells.get(k) ?? []), solid]);
      if (sign) { const m = compose(h.c.x, 0.1, h.c.z, -h.theta); m.multiply(new Matrix4().makeTranslation(sign.x, sign.y, sign.z)).multiply(new Matrix4().makeRotationY(Math.PI / 2)); signs.push({ m, name: sign.name, w: sign.w, own }); }
    }
    for (const gs of cells.values()) { const m = new Mesh(merge(gs), cutMat); m.castShadow = m.receiveShadow = true; m.customDepthMaterial = depth; this.group.add(m); }
    this.group.add(this.makeSigns(signs));
    const cath = cathedral(); cath.translate(CATHEDRAL.c.x, 0.1, CATHEDRAL.c.z); owner(cath, CATHEDRAL.c.x, CATHEDRAL.c.z, 14);
    const cm = new Mesh(cath, cutMat); cm.castShadow = cm.receiveShadow = true; cm.customDepthMaterial = depth; this.group.add(cm);

    // Mobilier instancié.
    const of = (k: string) => L.props.filter((p) => p.kind === k);
    const field = (g: BufferGeometry, list: { m: Matrix4; x: number; z: number; color?: Color }[], cap: number, m: Material = cutMat) => { const f = new Field(g, m, list, cap); f.mesh.customDepthMaterial = depth; this.fields.push(f); this.group.add(f.mesh); };
    const tree = merge([at(cyl(0.13, 0.2, 1.6, '#9a6a4c', 8), 0, 0.8, 0), at(ball(1.25, 1.15, 1.25, '#5fbf63', 12), 0, 2.5, 0), at(ball(0.85, 0.8, 0.85, '#7dd16b', 11), 0.35, 3.35, 0.2), at(ball(0.7, 0.62, 0.7, '#4fae5d', 10), -0.6, 2.9, -0.45)]);
    const pine = merge([at(cyl(0.12, 0.18, 1, '#8a5d49', 8), 0, 0.5, 0), at(cone(1.25, 1.9, '#3f9f6d', 9), 0, 1.75, 0), at(cone(0.98, 1.7, '#4bb079', 9), 0, 2.75, 0), at(cone(0.66, 1.4, '#5cc489', 9), 0, 3.7, 0)]);
    const inst = (p: { at: V2; theta: number; size: number }, y = 0.1) => ({ m: compose(p.at.x, y, p.at.z, -p.theta, p.size), x: p.at.x, z: p.at.z });
    const trees = of('tree'), town = (p: { at: V2 }) => Math.hypot(p.at.x + 40, p.at.z + 10) < 175;
    field(tree, trees.filter((p, i) => town(p) && i % 4 !== 0).map((p) => inst(p)), 130);
    field(pine, trees.filter((p, i) => !town(p) || i % 4 === 0).map((p) => inst(p)), 90);
    field(merge([at(ball(0.6, 0.5, 0.6, '#63bf62', 9), 0, 0.4, 0), at(ball(0.4, 0.36, 0.4, '#83d46c', 8), 0.35, 0.5, 0.2)]), of('bush').map((p) => inst(p)), 60);
    field(merge([at(cyl(0.06, 0.09, 3.6, C.ink, 8), 0, 1.8, 0), at(ball(0.24, 0.26, 0.24, '#fff2b8', 10), 0, 3.75, 0), at(cone(0.3, 0.22, C.ink, 10), 0, 4.0, 0), at(cyl(0.16, 0.18, 0.2, C.ink, 8), 0, 0.1, 0)]), of('lamp').map((p) => inst(p)), 24);
    field(merge([at(cyl(0.07, 0.08, 0.8, C.ink, 8), 0, 0.4, 0), at(ball(0.1, 0.1, 0.1, C.lime, 8), 0, 0.84, 0)]), of('bollard').map((p) => inst(p)), 130, flatMat);
    field(merge([at(box(0.5, 0.09, 1.8, C.wood, 0.03), 0, 0.5, 0), at(box(0.08, 0.4, 1.8, C.wood, 0.03), -0.26, 0.8, 0), at(box(0.4, 0.45, 0.1, C.ink), 0, 0.25, 0.7), at(box(0.4, 0.45, 0.1, C.ink), 0, 0.25, -0.7)]), of('bench').map((p) => inst(p)), 10, flatMat);

    // Passants.
    const crowd = (g: BufferGeometry, m: Material, cap: number): InstancedMesh => {
      const q = new InstancedMesh(g, m, cap); q.instanceMatrix.setUsage(DynamicDrawUsage); q.castShadow = q.receiveShadow = true; q.frustumCulled = false; q.count = 0; nearShade(q); this.group.add(q); return q;
    };
    for (const a of ANIMALS) { this.walkers.push(crowd(fullGeometry(a.id, 0.6), flatMat, 20)); this.farWalkers.push(crowd(fullGeometry(a.id, 0.3), flatMat, 20)); this.drivers.push(crowd(headGeometry(a.id, 0.6), flatMat, 24)); }
    for (const id of Object.keys(PARKED) as ParkedId[]) {
      const g = this.geo(id), body = crowd(g.paint, mats.body, 24);
      body.setColorAt(0, new Color('#fff'));
      this.traffic.set(id, [body, crowd(g.trim, mats.trim, 24)]);
    }

    // Causses autour de la ville.
    const hr = rng(3), hills: BufferGeometry[] = [];
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2, rx = (WORLD.maxX - WORLD.minX) / 2 + 45 + hr() * 30, rz = (WORLD.maxZ - WORLD.minZ) / 2 + 40 + hr() * 26;
      const s = 34 + hr() * 26;
      hills.push(at(ball(s, 12 + hr() * 20, s, hr() < 0.5 ? '#9fcf5c' : '#8cc460', 12), (WORLD.minX + WORLD.maxX) / 2 + Math.cos(a) * rx, -3, (WORLD.minZ + WORLD.maxZ) / 2 + Math.sin(a) * rz));
    }
    this.group.add(new Mesh(merge(hills), flatMat));
  }

  private makeSigns(list: { m: Matrix4; name: number; w: number; own: [number, number, number] }[]): Group {
    const grp = new Group();
    const mat = SHOPS.map((name, i) => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 40;
      const g = c.getContext('2d')!; g.fillStyle = i % 2 ? '#fff3df' : '#27235f'; g.beginPath(); g.roundRect(0, 0, 256, 40, 12); g.fill();
      g.fillStyle = i % 2 ? '#27235f' : '#e6f25c'; g.font = '600 30px "Fredoka Variable", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 128, 22);
      const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
      return withCutaway(new MeshBasicMaterial({ map: t, transparent: true }));
    });
    for (const s of list) grp.add(new Mesh(owner(new PlaneGeometry(s.w, (s.w * 40) / 256).applyMatrix4(s.m), ...s.own), mat[s.name]));
    return grp;
  }

  private geo(id: ParkedId): ReturnType<typeof parkedGeometry> {
    let g = this.carGeo.get(id);
    if (!g) { g = parkedGeometry(id); this.carGeo.set(id, g); }
    return g;
  }

  setParked(cars: ParkedCar[]): void {
    for (const f of this.carFields) { this.group.remove(f.mesh); f.mesh.dispose(); }
    this.carFields = [];
    for (const id of Object.keys(PARKED) as ParkedId[]) {
      const list = cars.filter((c) => c.kind === id);
      if (!list.length) continue;
      const geo = this.geo(id);
      const items = list.map((c) => ({ m: compose(c.c.x, 0, c.c.z, -c.theta), x: c.c.x, z: c.c.z, color: new Color(id === 'van' && c.color % 2 ? '#f7efe4' : CARS[c.color % CARS.length]) }));
      const a = new Field(geo.paint, this.mats.body, items, 90), b = new Field(geo.trim, this.mats.trim, items.map(({ m, x, z }) => ({ m, x, z })), 90);
      this.carFields.push(a, b); this.group.add(a.mesh, b.mesh);
    }
    this.lastFocus = v(1e9, 0);
  }

  /** Force le tri des éléments visibles à la prochaine image. */
  refresh(): void { this.lastFocus = v(1e9, 0); }
  update(focus: V2, radius: number, t: number, joy: number, shade: number): void {
    if (dist(focus, this.lastFocus) > 4) {
      this.lastFocus = { ...focus };
      for (const f of [...this.fields, ...this.carFields]) f.update(focus, radius, shade);
    }
    this.drawLife(focus, radius, t, joy, shade);
    for (const w of this.water) { w.position.x = Math.sin(t * 0.35) * 0.9; w.position.z = Math.cos(t * 0.3) * 0.5; }
  }

  private drawLife(f: V2, radius: number, t: number, joy: number, shade: number): void {
    const near = (p: V2) => Math.abs(p.x - f.x) < radius && Math.abs(p.z - f.z) < radius;
    const m = new Matrix4(), tilt = new Matrix4();
    const all = [...this.walkers, ...this.farWalkers, ...this.drivers, ...[...this.traffic.values()].flat()];
    for (const q of all) { q.count = 0; shaded.set(q, 0); }
    const sorted = <T extends V2>(list: T[]) => list.filter(near).map((o) => ({ o, d: dist(o, f) })).sort((a, b) => a.d - b.d);
    const push = (q: InstancedMesh, mat: Matrix4, d: number, color?: Color) => { if (q.count >= q.instanceMatrix.count) return; q.setMatrixAt(q.count, mat); if (color) q.setColorAt(q.count, color); q.count++; if (d <= shade) shaded.set(q, q.count); };
    for (const { o: w, d } of sorted(this.life?.walkers ?? [])) {
      // Démarche de peluche : on se dandine en marchant, on respire à l'arrêt, on saute de joie.
      const y = joy > 0 ? Math.abs(Math.sin(t * 9 + w.phase)) * 0.45 * joy : w.going ? Math.abs(Math.sin(w.phase)) * 0.07 : 0;
      m.copy(compose(w.x, (w.cross && w.cross.t > 1.4 && w.cross.t < 7 ? 0.01 : 0.13) + y, w.z, -w.theta, w.size));
      if (w.going) m.multiply(tilt.makeRotationX(Math.sin(w.phase) * 0.11));
      push((d > FINE ? this.farWalkers : this.walkers)[w.animal], m, d);
    }
    for (const { o: c, d } of sorted(this.life?.cars ?? [])) {
      m.copy(compose(c.x, 0, c.z, -c.theta));
      const [body, trim] = this.traffic.get(c.kind)!;
      push(body, m, d, CAR_COLORS[c.color % CAR_COLORS.length]); push(trim, m, d);
      m.multiply(tilt.makeTranslation(c.kind === 'van' ? 1.15 : -0.05, PARKED[c.kind].height - (c.kind === 'van' ? 0.12 : 0.06), -0.2));
      push(this.drivers[c.animal], m, d);
    }
    for (const q of all) { q.instanceMatrix.needsUpdate = true; if (q.instanceColor) q.instanceColor.needsUpdate = true; }
  }
}
function insideRegion(p: V2, ring: V2[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i].z > p.z !== ring[j].z > p.z && p.x < ((ring[j].x - ring[i].x) * (p.z - ring[i].z)) / (ring[j].z - ring[i].z) + ring[i].x) c = !c;
  return c;
}
