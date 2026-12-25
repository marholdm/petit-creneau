import { BufferGeometry, Group, Mesh, type Material } from 'three';
import { at, ball, capsule, cone, cyl, merge, torus } from './geo.ts';

export type AnimalId = 'vache' | 'nounours' | 'hippo' | 'chouette';
export const ANIMALS: { id: AnimalId; name: string; line: string }[] = [
  { id: 'vache', name: 'Marguerite', line: "Vache de l'Aubrac. Regarde passer les trains, et les créneaux ratés." },
  { id: 'nounours', name: 'Gaston', line: "Nounours. Conduit en chaussettes, c'est plus doux pour les pédales." },
  { id: 'hippo', name: 'Pépita', line: 'Hippopotame. Prend large, au sens propre.' },
  { id: 'chouette', name: 'Hulotte', line: 'Chouette. Tourne la tête à 270°, très pratique en marche arrière.' },
];

const INK = '#2b2550';
const eyes = (x: number, y: number, z: number, r = 0.055): BufferGeometry[] => [-1, 1].flatMap((d) => [
  at(ball(r * 0.7, r * 1.15, r, INK, 10), x, y, d * z),
  at(ball(r * 0.3, r * 0.36, r * 0.34, '#ffffff', 6), x + r * 0.55, y + r * 0.45, d * z - r * 0.28),
]);
const cheeks = (x: number, y: number, z: number, c = '#ff9aa8'): BufferGeometry[] => [-1, 1].map((d) => at(ball(0.03, 0.04, 0.065, c, 8), x, y, d * z));

/** Tête d'environ 80 cm, tournée vers +x, posée sur y = 0. */
export function headGeometry(id: AnimalId): BufferGeometry {
  const g: BufferGeometry[] = [];
  const y = 0.42;
  if (id === 'vache') {
    const fur = '#dfa56c', dark = '#a56a43';
    g.push(at(ball(0.4, 0.41, 0.42, fur, 22), 0, y, 0));
    g.push(at(ball(0.24, 0.2, 0.31, '#ffe3d3', 18), 0.27, y - 0.15, 0));
    for (const d of [-1, 1]) {
      g.push(at(ball(0.035, 0.045, 0.04, '#c97f78', 8), 0.48, y - 0.12, d * 0.11));
      g.push(at(ball(0.05, 0.12, 0.1, dark, 10), 0.31, y + 0.12, d * 0.17)); // khôl de l'Aubrac
      const ear = ball(0.08, 0.1, 0.2, fur, 12); ear.rotateX(d * 0.35); g.push(at(ear, -0.02, y + 0.12, d * 0.5));
      const inner = ball(0.03, 0.06, 0.13, '#ffc2b8', 10); inner.rotateX(d * 0.35); g.push(at(inner, 0.05, y + 0.12, d * 0.5));
      const h1 = capsule(0.055, 0.13, '#fff1d6', 8); h1.rotateX(d * 0.85); g.push(at(h1, 0, y + 0.4, d * 0.25));
      const h2 = cone(0.05, 0.16, '#5b4a5e', 8); h2.rotateX(d * 0.1); g.push(at(h2, 0, y + 0.53, d * 0.33));
    }
    g.push(at(ball(0.13, 0.1, 0.13, '#f3c58f', 12), 0.12, y + 0.38, 0), at(ball(0.09, 0.07, 0.1, '#f3c58f', 10), 0.24, y + 0.33, 0.03));
    g.push(...eyes(0.36, y + 0.1, 0.17));
    const smile = capsule(0.012, 0.13, '#b56b6b', 6); smile.rotateX(Math.PI / 2); g.push(at(smile, 0.475, y - 0.24, 0));
  } else if (id === 'nounours') {
    const fur = '#a86f4a';
    g.push(at(ball(0.4, 0.39, 0.43, fur, 22), 0, y, 0));
    for (const d of [-1, 1]) {
      g.push(at(ball(0.09, 0.15, 0.15, fur, 14), -0.03, y + 0.33, d * 0.31));
      g.push(at(ball(0.05, 0.09, 0.09, '#f0c39a', 10), 0.04, y + 0.33, d * 0.31));
    }
    g.push(at(ball(0.18, 0.15, 0.2, '#f3d0a8', 16), 0.29, y - 0.11, 0));
    g.push(at(ball(0.06, 0.05, 0.075, INK, 10), 0.46, y - 0.05, 0));
    const smile = capsule(0.012, 0.07, '#7b4a3a', 6); smile.rotateX(Math.PI / 2); g.push(at(smile, 0.455, y - 0.16, 0));
    g.push(...eyes(0.36, y + 0.07, 0.17), ...cheeks(0.35, y - 0.06, 0.26));
  } else if (id === 'hippo') {
    const skin = '#a9a2df', light = '#c5bdf0';
    g.push(at(ball(0.36, 0.36, 0.4, skin, 22), -0.03, y + 0.03, 0));
    g.push(at(ball(0.3, 0.25, 0.41, light, 20), 0.26, y - 0.14, 0));
    for (const d of [-1, 1]) {
      g.push(at(ball(0.05, 0.06, 0.07, '#7f77c4', 10), 0.44, y + 0.04, d * 0.17));
      g.push(at(ball(0.06, 0.1, 0.09, skin, 10), -0.08, y + 0.39, d * 0.26), at(ball(0.03, 0.055, 0.05, '#ffb3c7', 8), -0.03, y + 0.39, d * 0.26));
      const tooth = cyl(0.035, 0.03, 0.08, '#fff8e6', 8); g.push(at(tooth, 0.5, y - 0.33, d * 0.12));
      g.push(at(ball(0.09, 0.1, 0.09, light, 10), 0.22, y + 0.24, d * 0.19));
    }
    g.push(...eyes(0.285, y + 0.25, 0.19, 0.05), ...cheeks(0.42, y - 0.14, 0.32));
  } else {
    const f = '#8f7bc8', face = '#fff0d8';
    g.push(at(ball(0.38, 0.41, 0.43, f, 22), 0, y, 0));
    for (const d of [-1, 1]) {
      const disc = ball(0.09, 0.2, 0.2, face, 16); disc.rotateY(-d * 0.42); g.push(at(disc, 0.3, y + 0.06, d * 0.17));
      const tuft = cone(0.1, 0.26, '#75609f', 8); tuft.rotateX(d * 0.55); g.push(at(tuft, -0.02, y + 0.4, d * 0.3));
      const ring = torus(0.095, 0.02, '#ffb84d'); ring.rotateY(Math.PI / 2 - d * 0.42); g.push(at(ring, 0.385, y + 0.08, d * 0.175));
    }
    const beak = cone(0.065, 0.15, '#ff9a3d', 10); beak.rotateZ(-Math.PI * 0.72); g.push(at(beak, 0.42, y - 0.05, 0));
    g.push(...eyes(0.385, y + 0.08, 0.17, 0.075));
  }
  return merge(g);
}

const SHIRT: Record<AnimalId, [string, string]> = { vache: ['#fff6e8', '#f0483e'], nounours: ['#ffd23f', '#3f7df0'], hippo: ['#ff8fbf', '#fff3df'], chouette: ['#4fd1a5', '#27235f'] };
const LIMB: Record<AnimalId, string> = { vache: '#dfa56c', nounours: '#a86f4a', hippo: '#a9a2df', chouette: '#8f7bc8' };

/** Corps assis sur y = 0, environ 75 cm : pull rayé et foulard. */
export function bodyGeometry(id: AnimalId): BufferGeometry {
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
  if (id === 'vache') { const t = capsule(0.02, 0.22, limb, 6); t.rotateZ(-0.7); g.push(at(t, -0.3, 0.4, 0), at(ball(0.05, 0.07, 0.05, '#a56a43', 8), -0.4, 0.27, 0)); }
  if (id === 'nounours') g.push(at(ball(0.08, 0.08, 0.08, limb, 10), -0.26, 0.3, 0));
  return merge(g);
}
/** Personnage entier en une seule géométrie (passants, portraits). */
export const fullGeometry = (id: AnimalId): BufferGeometry => merge([bodyGeometry(id), at(headGeometry(id), 0, 0.72, 0)]);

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
