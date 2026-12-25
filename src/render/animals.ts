import { BufferGeometry, Group, Mesh, TorusGeometry, type Material } from 'three';
import { at, ball as fullBall, capsule, cone, cyl, merge, paint, torus } from './geo.ts';

export type AnimalId = 'vache' | 'nounours' | 'hippo' | 'chouette';
export const ANIMALS: { id: AnimalId; name: string; line: string }[] = [
  { id: 'vache', name: 'Marguerite', line: "Vache à taches. Regarde passer les trains, et les créneaux ratés." },
  { id: 'nounours', name: 'Gaston', line: "Nounours. Conduit en chaussettes, c'est plus doux pour les pédales." },
  { id: 'hippo', name: 'Pépita', line: 'Hippopotame. Prend large, au sens propre.' },
  { id: 'chouette', name: 'Neige', line: 'Chouette blanche. Tourne la tête à 270°, très pratique en marche arrière.' },
];

const INK = '#2b2550', BLACK = '#26233a';
/** Finesse des sphères : réduite pour les passants, vus de loin et nombreux. */
let fine = 1;
const ball = (a: number, b: number, c: number, color: string, seg = 14): BufferGeometry => fullBall(a, b, c, color, Math.max(6, Math.round(seg * fine)));

/** Sourire : un arc posé sur le museau, qui en suit l'arrondi. */
function smile(x: number, y: number, r: number, color: string, thick = 0.017, bend = 1.6): BufferGeometry {
  const arc = Math.PI * 0.78, g = new TorusGeometry(r, thick, 6, 14, arc);
  g.rotateZ(-Math.PI / 2 - arc / 2); g.rotateY(Math.PI / 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) - bend * p.getZ(i) ** 2);
  g.computeVertexNormals();
  return at(paint(g, color), x, y, 0);
}
/** Tache plaquée sur une boule : az autour de la verticale, el vers le haut (radians). */
function patch(c: [number, number, number], r: [number, number, number], az: number, el: number, w: number, h: number): BufferGeometry {
  const g = ball(0.045, h, w, BLACK, 14);
  g.rotateZ(el); g.rotateY(-az);
  return at(g, c[0] + r[0] * 0.965 * Math.cos(el) * Math.cos(az), c[1] + r[1] * 0.965 * Math.sin(el), c[2] + r[2] * 0.965 * Math.cos(el) * Math.sin(az));
}
const eyes = (x: number, y: number, z: number, r = 0.055): BufferGeometry[] => [-1, 1].flatMap((d) => [
  at(ball(r * 0.7, r * 1.15, r, INK, 10), x, y, d * z),
  at(ball(r * 0.3, r * 0.36, r * 0.34, '#ffffff', 6), x + r * 0.55, y + r * 0.45, d * z - r * 0.28),
]);
const cheeks = (x: number, y: number, z: number, c = '#ff9aa8'): BufferGeometry[] => [-1, 1].map((d) => at(ball(0.03, 0.04, 0.065, c, 8), x, y, d * z));

/** Tête d'environ 80 cm, tournée vers +x, posée sur y = 0. */
export function headGeometry(id: AnimalId, detail = 1): BufferGeometry {
  fine = detail;
  const g: BufferGeometry[] = [];
  const y = 0.42;
  if (id === 'vache') {
    const fur = '#fffaf2', pink = '#ffb9bd';
    g.push(at(ball(0.4, 0.41, 0.42, fur, 22), 0, y, 0));
    const c: [number, number, number] = [0, y, 0], r: [number, number, number] = [0.4, 0.41, 0.42];
    g.push(patch(c, r, 0.55, 0.42, 0.17, 0.2), patch(c, r, -1.5, 0.35, 0.2, 0.16), patch(c, r, 2.5, 0.1, 0.2, 0.22), patch(c, r, -2.6, 0.75, 0.15, 0.13), patch(c, r, 1.7, -0.35, 0.11, 0.1));
    g.push(at(ball(0.24, 0.2, 0.31, pink, 18), 0.27, y - 0.15, 0));
    for (const d of [-1, 1]) {
      g.push(at(ball(0.03, 0.042, 0.036, '#d9707e', 8), 0.485, y - 0.09, d * 0.11));
      const ear = ball(0.08, 0.1, 0.2, d > 0 ? BLACK : fur, 12); ear.rotateX(d * 0.35); g.push(at(ear, -0.02, y + 0.12, d * 0.5));
      const inner = ball(0.03, 0.06, 0.13, pink, 10); inner.rotateX(d * 0.35); g.push(at(inner, 0.05, y + 0.12, d * 0.5));
      const h1 = capsule(0.055, 0.12, '#f1dcb4', 8); h1.rotateX(d * 0.6); g.push(at(h1, 0, y + 0.42, d * 0.23));
      // Blanc de l'œil, pour que le regard ressorte aussi sur la tache.
      g.push(at(ball(0.035, 0.085, 0.075, '#ffffff', 12), 0.352, y + 0.12, d * 0.16));
    }
    g.push(at(ball(0.12, 0.09, 0.13, BLACK, 12), 0.1, y + 0.39, 0));
    g.push(...eyes(0.378, y + 0.12, 0.16, 0.05), ...cheeks(0.335, y - 0.01, 0.29), smile(0.505, y - 0.13, 0.12, '#a8404f'));
  } else if (id === 'nounours') {
    const fur = '#d8a878';
    g.push(at(ball(0.4, 0.39, 0.43, fur, 22), 0, y, 0));
    for (const d of [-1, 1]) {
      g.push(at(ball(0.09, 0.15, 0.15, fur, 14), -0.03, y + 0.33, d * 0.31));
      g.push(at(ball(0.05, 0.09, 0.09, '#f8dcbc', 10), 0.04, y + 0.33, d * 0.31));
    }
    g.push(at(ball(0.18, 0.15, 0.2, '#fdeacf', 16), 0.29, y - 0.11, 0));
    g.push(at(ball(0.06, 0.05, 0.075, INK, 10), 0.46, y - 0.05, 0));
    g.push(smile(0.475, y - 0.1, 0.085, '#8a4a3c', 0.016, 3));
    g.push(...eyes(0.36, y + 0.07, 0.17), ...cheeks(0.35, y - 0.06, 0.26));
  } else if (id === 'hippo') {
    const skin = '#a9a2df', light = '#c5bdf0';
    g.push(at(ball(0.36, 0.36, 0.4, skin, 22), -0.03, y + 0.03, 0));
    g.push(at(ball(0.3, 0.25, 0.41, light, 20), 0.26, y - 0.14, 0));
    for (const d of [-1, 1]) {
      g.push(at(ball(0.05, 0.06, 0.07, '#7f77c4', 10), 0.44, y + 0.04, d * 0.17));
      g.push(at(ball(0.06, 0.1, 0.09, skin, 10), -0.08, y + 0.39, d * 0.26), at(ball(0.03, 0.055, 0.05, '#ffb3c7', 8), -0.03, y + 0.39, d * 0.26));
      g.push(at(cyl(0.03, 0.026, 0.06, '#fff8e6', 8), 0.535, y - 0.325, d * 0.06));
      g.push(at(ball(0.09, 0.1, 0.09, light, 10), 0.22, y + 0.24, d * 0.19));
    }
    g.push(smile(0.565, y - 0.13, 0.17, '#6a5fb0', 0.019, 0.9));
    g.push(...eyes(0.285, y + 0.25, 0.19, 0.05), ...cheeks(0.42, y - 0.14, 0.32));
  } else {
    const f = '#fbf8f4', face = '#ffffff', grey = '#b9b4cc';
    g.push(at(ball(0.38, 0.41, 0.43, f, 22), 0, y, 0));
    for (const d of [-1, 1]) {
      const disc = ball(0.09, 0.2, 0.2, face, 16); disc.rotateY(-d * 0.42); g.push(at(disc, 0.3, y + 0.06, d * 0.17));
      const rim = ball(0.08, 0.225, 0.225, grey, 16); rim.rotateY(-d * 0.42); g.push(at(rim, 0.288, y + 0.06, d * 0.17));
    }
    for (const [a, e] of [[1.5, 0.5], [-1.5, 0.5], [2.2, 0.1], [-2.2, 0.1], [3.1, 0.45], [2.7, -0.3], [-2.7, -0.3], [1.2, 1], [-1.2, 1]]) { const q = ball(0.02, 0.04, 0.065, grey, 8); q.rotateZ(e); q.rotateY(-a); g.push(at(q, 0.378 * Math.cos(e) * Math.cos(a), y + 0.408 * Math.sin(e), 0.428 * Math.cos(e) * Math.sin(a))); }
    const beak = cone(0.07, 0.17, '#ff9f2e', 12); beak.rotateZ(-Math.PI * 0.72); g.push(at(beak, 0.43, y - 0.01, 0));
    g.push(...eyes(0.385, y + 0.08, 0.165, 0.092), ...cheeks(0.34, y - 0.12, 0.25), smile(0.385, y - 0.14, 0.09, '#8b7f9c', 0.014, 0.9));
  }
  return merge(g);
}

const SHIRT: Record<AnimalId, [string, string]> = { vache: ['#f0584a', '#fff3df'], nounours: ['#ffd23f', '#3f7df0'], hippo: ['#ff8fbf', '#fff3df'], chouette: ['#4fd1a5', '#27235f'] };
const LIMB: Record<AnimalId, string> = { vache: '#fffaf2', nounours: '#d8a878', hippo: '#a9a2df', chouette: '#fbf8f4' };

/** Corps assis sur y = 0, environ 75 cm : pull rayé et foulard. */
export function bodyGeometry(id: AnimalId, detail = 1): BufferGeometry {
  fine = detail;
  const [shirt, scarf] = SHIRT[id], limb = LIMB[id];
  const g: BufferGeometry[] = [];
  g.push(at(ball(0.25, 0.34, 0.27, shirt, 18), 0, 0.46, 0));
  for (const yy of [0.36, 0.5]) { const r = torus(0.262, 0.02, scarf); r.rotateX(Math.PI / 2); g.push(at(r, 0, yy, 0)); }
  const sc = torus(0.17, 0.05, scarf); sc.rotateX(Math.PI / 2); g.push(at(sc, 0, 0.74, 0));
  for (const d of [-1, 1]) {
    g.push(at(capsule(0.085, 0.1, limb), 0.02, 0.14, d * 0.12), at(ball(0.12, 0.06, 0.09, INK, 10), 0.05, 0.055, d * 0.12));
    const arm = capsule(0.07, 0.2, shirt); arm.rotateX(d * -0.7); g.push(at(arm, 0.02, 0.52, d * 0.3));
    g.push(at(ball(0.075, 0.075, 0.075, limb, 10), 0.02, 0.4, d * 0.4));
  }
  if (id === 'vache') { const t = capsule(0.02, 0.22, limb, 6); t.rotateZ(-0.7); g.push(at(t, -0.3, 0.4, 0), at(ball(0.05, 0.07, 0.05, BLACK, 8), -0.4, 0.27, 0)); }
  if (id === 'chouette') for (const d of [-1, 1]) { const w = fullBall(0.07, 0.25, 0.13, '#e4e0ee', 12); w.rotateX(d * -0.35); g.push(at(w, -0.02, 0.48, d * 0.31)); }
  if (id === 'nounours') g.push(at(ball(0.08, 0.08, 0.08, limb, 10), -0.26, 0.3, 0));
  return merge(g);
}
/** Personnage entier en une seule géométrie (passants, portraits). */
export const fullGeometry = (id: AnimalId, detail = 1): BufferGeometry => merge([bodyGeometry(id, detail), at(headGeometry(id, detail), 0, 0.72, 0)]);

export class Animal {
  readonly group = new Group();
  readonly head: Mesh;
  constructor(id: AnimalId, mat: Material, withBody: boolean) {
    this.head = new Mesh(headGeometry(id), mat);
    this.head.castShadow = true;
    if (withBody) {
      const b = new Mesh(bodyGeometry(id), mat); b.castShadow = true;
      this.head.position.y = 0.72;
      this.group.add(b);
    }
    this.group.add(this.head);
  }
}
