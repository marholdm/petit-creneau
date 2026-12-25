import { BufferAttribute, BufferGeometry, Color, Matrix4, ShapeUtils, SphereGeometry, Vector2, CylinderGeometry, BoxGeometry, CapsuleGeometry, ConeGeometry, TorusGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Region } from '../city/layout.ts';

/** Teinte une géométrie avec une couleur par sommet. */
export function paint<T extends BufferGeometry>(g: T, color: string | Color): T {
  const c = color instanceof Color ? color : new Color(color);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new BufferAttribute(a, 3));
  return g;
}
/** Assombrit le bas d'un volume : fausse occlusion ambiante. */
export function groundShade(g: BufferGeometry, h = 1.2, k = 0.8): BufferGeometry {
  const p = g.getAttribute('position'), c = g.getAttribute('color');
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, p.getY(i) / h));
    const f = k + (1 - k) * t;
    c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * (f + (1 - f) * 0.35));
  }
  return g;
}
export const at = <T extends BufferGeometry>(g: T, x: number, y: number, z: number): T => { g.translate(x, y, z); return g; };

export function merge(list: BufferGeometry[]): BufferGeometry {
  const clean = list.map((g) => {
    const q = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'color', 'aC'].includes(k)) q.deleteAttribute(k);
    return q;
  });
  return mergeGeometries(clean, false)!;
}

/** Marque une géométrie comme appartenant à un bâtiment (voir cutaway.ts). */
export function owner(g: BufferGeometry, x: number, z: number, h: number): BufferGeometry {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = x; a[i * 3 + 1] = z; a[i * 3 + 2] = h; }
  g.setAttribute('aC', new BufferAttribute(a, 3));
  return g;
}

export const box = (w: number, h: number, d: number, color: string, r = 0): BufferGeometry =>
  paint(r > 0 ? new RoundedBoxGeometry(w, h, d, 2, r) : new BoxGeometry(w, h, d), color);
export const ball = (rx: number, ry: number, rz: number, color: string, seg = 14): BufferGeometry => {
  const g = new SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.7)));
  g.scale(rx, ry, rz);
  g.computeVertexNormals();
  return paint(g, color);
};
export const cyl = (r0: number, r1: number, h: number, color: string, seg = 14): BufferGeometry => paint(new CylinderGeometry(r0, r1, h, seg), color);
export const cone = (r: number, h: number, color: string, seg = 14): BufferGeometry => paint(new ConeGeometry(r, h, seg), color);
export const capsule = (r: number, h: number, color: string, seg = 10): BufferGeometry => paint(new CapsuleGeometry(r, h, 4, seg), color);
export const torus = (r: number, t: number, color: string): BufferGeometry => paint(new TorusGeometry(r, t, 8, 20), color);

/** Rectangle à plat sur le sol. */
export function flat(cx: number, cz: number, theta: number, l: number, w: number, y: number, color: string): BufferGeometry {
  const c = Math.cos(theta), s = Math.sin(theta), a = l / 2, b = w / 2;
  const p = [[a, -b], [a, b], [-a, b], [-a, -b]].map(([x, z]) => [cx + c * x - s * z, y, cz + s * x + c * z]);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([...p[0], ...p[3], ...p[2], ...p[0], ...p[2], ...p[1]]), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  return paint(g, color);
}

/** Surface plate, avec parois verticales si y0 < y1. */
export function slab(regions: Region[], y0: number, y1: number, top: string, side: string): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const ct = new Color(top), cs = new Color(side);
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: Color) => { pos.push(x, y, z); nor.push(nx, ny, nz); col.push(c.r, c.g, c.b); };
  for (const r of regions) {
    const outer = r.outer.map((p) => new Vector2(p.x, p.z));
    const holes = r.holes.map((h) => h.map((p) => new Vector2(p.x, p.z)));
    const all = [...outer, ...holes.flat()];
    for (const f of ShapeUtils.triangulateShape(outer, holes)) {
      const [a, b, c] = f.map((i) => all[i]);
      // Oriente vers le haut.
      const up = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0;
      for (const q of up ? [a, b, c] : [a, c, b]) push(q.x, y1, q.y, 0, 1, 0, ct);
    }
    if (y0 >= y1) continue;
    for (const ring of [r.outer, ...r.holes]) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l;
        push(a.x, y1, a.z, nx, 0, nz, cs); push(b.x, y1, b.z, nx, 0, nz, cs); push(b.x, y0, b.z, nx, 0, nz, cs);
        push(a.x, y1, a.z, nx, 0, nz, cs); push(b.x, y0, b.z, nx, 0, nz, cs); push(a.x, y0, a.z, nx, 0, nz, cs);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  return g;
}

export interface Station { x: number; hw: number; y0: number; y1: number }
/**
 * Volume lissé le long d'un axe, sections en super-ellipse : carrosseries rondes façon jouet.
 * taper : rétrécissement en haut ; a0/a1 : portion de la section (degrés, 0 = droite, 90 = haut).
 */
export function loft(st: Station[], color: string, o: { e?: number; seg?: number; taper?: number; a0?: number; a1?: number; grow?: number; caps?: boolean } = {}): BufferGeometry {
  const { e = 4, seg = 20, taper = 0, a0 = 0, a1 = 360, grow = 0, caps = true } = o;
  const full = a1 - a0 >= 359.9;
  const pos: number[] = [], idx: number[] = [];
  const p2 = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / e);
  for (const s of st) {
    const mid = (s.y0 + s.y1) / 2, hh = (s.y1 - s.y0) / 2 + grow, hw = s.hw + grow;
    for (let i = 0; i <= seg; i++) {
      const a = ((a0 + ((a1 - a0) * i) / seg) * Math.PI) / 180;
      const y = p2(Math.sin(a));
      const w = hw * (1 - taper * (y + 1) / 2);
      pos.push(s.x, mid + hh * y, w * p2(Math.cos(a)));
    }
  }
  const R = seg + 1;
  for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * R + j, b = a + 1, c = a + R, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  if (caps && full) for (const [k, flip] of [[0, false], [st.length - 1, true]] as const) {
    const s = st[k], ci = pos.length / 3;
    pos.push(s.x, (s.y0 + s.y1) / 2, 0);
    for (let j = 0; j < seg; j++) { const a = k * R + j; if (flip) idx.push(ci, a + 1, a); else idx.push(ci, a, a + 1); }
  }
  let g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  if (full) g = mergeVertices(g, 1e-4);
  g.computeVertexNormals();
  return paint(g, color);
}

export const compose = (x: number, y: number, z: number, ry: number, s = 1, sy = s): Matrix4 => {
  const m = new Matrix4().makeRotationY(ry);
  m.scale({ x: s, y: sy, z: s } as never);
  m.setPosition(x, y, z);
  return m;
};
