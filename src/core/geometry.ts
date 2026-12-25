/**
 * Géométrie 2D vue de dessus.
 * Repère : x vers l'est, z vers le sud (comme Three.js, y vers le haut).
 * Un cap θ donne la direction (cos θ, sin θ) ; θ augmente quand on tourne à droite.
 */
export interface V2 { x: number; z: number }
export type Poly = V2[];

export const v = (x: number, z: number): V2 => ({ x, z });
export const add = (a: V2, b: V2): V2 => ({ x: a.x + b.x, z: a.z + b.z });
export const sub = (a: V2, b: V2): V2 => ({ x: a.x - b.x, z: a.z - b.z });
export const mul = (a: V2, k: number): V2 => ({ x: a.x * k, z: a.z * k });
export const dot = (a: V2, b: V2): number => a.x * b.x + a.z * b.z;
export const len = (a: V2): number => Math.hypot(a.x, a.z);
export const dist = (a: V2, b: V2): number => Math.hypot(a.x - b.x, a.z - b.z);
export const norm = (a: V2): V2 => { const l = len(a) || 1; return { x: a.x / l, z: a.z / l }; };
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
/** Vecteur « à droite » d'une direction. */
export const right = (d: V2): V2 => ({ x: -d.z, z: d.x });
export const dirOf = (theta: number): V2 => ({ x: Math.cos(theta), z: Math.sin(theta) });
export const angleOf = (d: V2): number => Math.atan2(d.z, d.x);
/** Ramène un angle dans ]-π, π]. */
export const wrap = (a: number): number => {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a <= 0) a += 2 * Math.PI;
  return a - Math.PI;
};
export const deg = (rad: number): number => (rad * 180) / Math.PI;
export const rad = (d: number): number => (d * Math.PI) / 180;

/** Passe un point local (avant, droite) dans le repère du monde. */
export function toWorld(origin: V2, theta: number, fwd: number, rgt: number): V2 {
  const c = Math.cos(theta), s = Math.sin(theta);
  return { x: origin.x + c * fwd - s * rgt, z: origin.z + s * fwd + c * rgt };
}
/** Inverse de toWorld : renvoie { x: avant, z: droite }. */
export function toLocal(origin: V2, theta: number, p: V2): V2 {
  const c = Math.cos(theta), s = Math.sin(theta);
  const dx = p.x - origin.x, dz = p.z - origin.z;
  return { x: c * dx + s * dz, z: -s * dx + c * dz };
}

/** Rectangle orienté : centre, cap, longueur (dans l'axe) et largeur. */
export function rectPoly(c: V2, theta: number, length: number, width: number): Poly {
  const l = length / 2, w = width / 2;
  return [toWorld(c, theta, l, -w), toWorld(c, theta, l, w), toWorld(c, theta, -l, w), toWorld(c, theta, -l, -w)];
}

export function circlePoly(c: V2, r: number, n = 8): Poly {
  const out: Poly = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r });
  }
  return out;
}

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number }
export function bounds(p: Poly, pad = 0): Box {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const q of p) {
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.z < minZ) minZ = q.z;
    if (q.z > maxZ) maxZ = q.z;
  }
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}
export const boxesTouch = (a: Box, b: Box): boolean =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;

/** Profondeur d'interpénétration de deux polygones convexes (≤ 0 : ils ne se touchent pas). */
export function overlapDepth(a: Poly, b: Poly): number {
  let depth = Infinity;
  for (let k = 0; k < 2; k++) {
    const p = k === 0 ? a : b;
    for (let i = 0; i < p.length; i++) {
      const q = p[(i + 1) % p.length], r = p[i];
      let nx = q.z - r.z, nz = r.x - q.x;
      const l = Math.hypot(nx, nz);
      if (l < 1e-9) continue;
      nx /= l; nz /= l;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const s of a) { const d = s.x * nx + s.z * nz; if (d < a0) a0 = d; if (d > a1) a1 = d; }
      for (const s of b) { const d = s.x * nx + s.z * nz; if (d < b0) b0 = d; if (d > b1) b1 = d; }
      const o = Math.min(a1 - b0, b1 - a0);
      if (o < depth) depth = o;
      if (depth <= 0) return depth;
    }
  }
  return depth;
}

export function pointSegDist(p: V2, a: V2, b: V2): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l2, 0, 1) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}

/** Distance entre deux polygones convexes qui ne se touchent pas. */
export function polyDist(a: Poly, b: Poly): number {
  if (overlapDepth(a, b) > 0) return 0;
  let m = Infinity;
  for (const p of a) for (let i = 0; i < b.length; i++) m = Math.min(m, pointSegDist(p, b[i], b[(i + 1) % b.length]));
  for (const p of b) for (let i = 0; i < a.length; i++) m = Math.min(m, pointSegDist(p, a[i], a[(i + 1) % a.length]));
  return m;
}

/** Point dans un ensemble d'anneaux (règle pair-impair, trous compris). */
export function inRings(p: V2, rings: Poly[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
  }
  return inside;
}
export function ringsEdgeDist(p: V2, rings: Poly[]): number {
  let m = Infinity;
  for (const r of rings) for (let i = 0; i < r.length; i++) m = Math.min(m, pointSegDist(p, r[i], r[(i + 1) % r.length]));
  return m;
}

/** Index spatial d'un ensemble d'anneaux : tests d'appartenance et de distance rapides. */
export class RingIndex {
  private rows = new Map<number, [V2, V2][]>();
  private cells = new Map<number, [V2, V2][]>();
  private static H = 3;
  private static C = 6;
  readonly rings: Poly[];
  constructor(rings: Poly[]) {
    this.rings = rings;
    const put = (m: Map<number, [V2, V2][]>, k: number, e: [V2, V2]) => { const l = m.get(k); if (l) l.push(e); else m.set(k, [e]); };
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const e: [V2, V2] = [r[i], r[(i + 1) % r.length]];
        const z0 = Math.min(e[0].z, e[1].z), z1 = Math.max(e[0].z, e[1].z);
        for (let j = Math.floor(z0 / RingIndex.H); j <= Math.floor(z1 / RingIndex.H); j++) put(this.rows, j, e);
        const C = RingIndex.C, x0 = Math.min(e[0].x, e[1].x), x1 = Math.max(e[0].x, e[1].x);
        for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let b = Math.floor(z0 / C); b <= Math.floor(z1 / C); b++) put(this.cells, a * 4096 + b, e);
      }
    }
  }
  has(p: V2): boolean {
    let inside = false;
    for (const [a, b] of this.rows.get(Math.floor(p.z / RingIndex.H)) ?? []) {
      if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  }
  /** Distance au bord, exacte jusqu'à 6 m (au-delà : renvoie au moins 6). */
  edge(p: V2): number {
    const C = RingIndex.C, i = Math.floor(p.x / C), j = Math.floor(p.z / C);
    let m = C;
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const [u, w] of this.cells.get(a * 4096 + b) ?? []) {
      const d = pointSegDist(p, u, w);
      if (d < m) m = d;
    }
    return m;
  }
}

/** Générateur pseudo-aléatoire à graine (la ville est la même à chaque partie). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
