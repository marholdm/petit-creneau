import { CanvasTexture, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Shape, TorusGeometry, Vector3, type BufferGeometry, type Material } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarSpec } from '../core/car-spec.ts';
import { rad } from '../core/geometry.ts';
import { at, ball, box, cyl, merge, paint } from './geo.ts';
import { C } from './palette.ts';

/** Matières de l'habitacle : plastique sombre en haut, tissu et garnitures plus clairs. */
const K = { pad: '#343060', dash: '#4b4680', low: '#3f3a70', satin: '#c4bfe2', black: '#1d1a3c', door: '#57518f', fabric: '#7d77bb', seat: '#454079', seam: '#8f89cc', roof: '#e6dfee', pillar: '#cfc7e2', floor: '#2b2752', belt: '#26224a', slat: '#5a5590' };

type P3 = [number, number, number];

/** Profil (x, y) étiré en largeur, arêtes adoucies. */
function prism(pts: [number, number][], z0: number, z1: number, color: string, r = 0.012): BufferGeometry {
  const s = new Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath();
  const g = new ExtrudeGeometry(s, { depth: z1 - z0 - 2 * r, bevelEnabled: r > 0, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 2, steps: 1 });
  g.translate(0, 0, z0 + r);
  return paint(toCreasedNormals(g, 0.7), color);
}
function screen(w: number, h: number, px: number): { mesh: Mesh; g: CanvasRenderingContext2D; tex: CanvasTexture } {
  const c = document.createElement('canvas'); c.width = px; c.height = Math.round((px * h) / w);
  const tex = new CanvasTexture(c); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
  return { mesh: new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex })), g: c.getContext('2d')!, tex };
}
const FONT = '"Fredoka Variable", sans-serif';

/** Habitacle façon Yaris : planche de bord, compteurs, écran, console, portes, sièges, pavillon. */
export class Cockpit {
  readonly group = new Group();
  private readonly wheel = new Group();
  private readonly dials = screen(0.31, 0.105, 620);
  private shown = '';

  constructor(s: CarSpec, mat: Material) {
    const g: BufferGeometry[] = [], H = s.height, w = s.width / 2, D = -0.36, IN = w - 0.075;
    const put = (q: BufferGeometry, x: number, y: number, z: number) => { g.push(at(q, x, y, z)); };
    /** Pièce allongée entre deux points, section plate. */
    const beam = (a: P3, b: P3, wx: number, wz: number, color: string, r = 0.02) => {
      const A = new Vector3(...a), B = new Vector3(...b), d = B.clone().sub(A), q = box(wx, d.length(), wz, color, r);
      q.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()));
      put(q, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    };
    const tilted = (q: BufferGeometry, a: number, x: number, y: number, z: number) => put(q.rotateZ(a), x, y, z);

    // Planche de bord : casquette moussée, bandeau satiné, bas de planche.
    g.push(prism([[2.34, 0.9], [2.32, 0.955], [2.1, 0.985], [1.86, 0.99], [1.73, 0.975], [1.672, 0.945], [1.665, 0.905], [1.7, 0.87], [2.34, 0.86]], -IN, IN, K.pad));
    g.push(prism([[1.8, 0.885], [1.705, 0.88], [1.692, 0.83], [1.71, 0.785], [1.8, 0.78]], -IN, IN, K.satin, 0.006));
    g.push(prism([[2.2, 0.8], [1.72, 0.795], [1.7, 0.74], [1.76, 0.56], [1.86, 0.46], [2.2, 0.44]], -IN, IN, K.dash));
    // Boîte à gants.
    tilted(box(0.02, 0.17, 0.44, K.low, 0.008), 0.3, 1.725, 0.675, 0.46); put(box(0.02, 0.018, 0.1, K.satin, 0.006), 1.69, 0.735, 0.46);

    // Visière des compteurs.
    g.push(prism([[2.02, 0.98], [1.86, 1.035], [1.7, 1.05], [1.6, 1.034], [1.597, 1.02], [1.66, 1.016], [1.69, 0.92], [2.02, 0.92]], D - 0.215, D + 0.215, K.pad, 0.016));
    for (const d of [-1, 1]) g.push(prism([[1.78, 1.035], [1.605, 1.026], [1.645, 0.9], [1.78, 0.89]], D + d * 0.2 - 0.018, D + d * 0.2 + 0.018, K.pad, 0.008));
    tilted(box(0.012, 0.125, 0.37, K.black, 0.004), -0.3, 1.668, 0.962, D);

    // Aérateurs ronds aux extrémités.
    for (const z of [-0.665, 0.665]) {
      put(cyl(0.056, 0.056, 0.03, K.satin, 28).rotateZ(Math.PI / 2), 1.672, 0.885, z); put(cyl(0.047, 0.047, 0.034, K.black, 28).rotateZ(Math.PI / 2), 1.67, 0.885, z);
      for (const y of [-0.022, 0, 0.022]) put(box(0.008, 0.005, 0.084 - Math.abs(y) * 0.7, K.slat), 1.651, 0.885 + y, z);
    }
    // Bloc central : écran entre deux aérateurs, puis la climatisation.
    const M = 0.06;
    g.push(prism([[1.8, 1.035], [1.668, 1.03], [1.652, 1.016], [1.668, 0.8], [1.8, 0.78]], M - 0.185, M + 0.185, K.black, 0.01));
    for (const d of [-1, 1]) {
      put(box(0.012, 0.115, 0.05, K.slat, 0.005), 1.657, 0.944, M + d * 0.145);
      for (let i = 0; i < 5; i++) put(box(0.012, 0.007, 0.044, K.black), 1.65, 0.901 + i * 0.0215, M + d * 0.145);
    }
    g.push(prism([[1.78, 0.79], [1.67, 0.79], [1.665, 0.775], [1.71, 0.64], [1.78, 0.63]], M - 0.15, M + 0.15, K.low, 0.01));
    for (const d of [-1, 0, 1]) { tilted(cyl(0.029, 0.031, 0.03, K.satin, 24).rotateZ(Math.PI / 2), 0.32, 1.678, 0.722, M + d * 0.09); tilted(cyl(0.021, 0.021, 0.036, K.pad, 24).rotateZ(Math.PI / 2), 0.32, 1.674, 0.723, M + d * 0.09); }

    // Console, levier, frein à main, porte-gobelets.
    g.push(prism([[1.78, 0.63], [1.5, 0.6], [1.2, 0.575], [0.72, 0.56], [0.7, 0.44], [1.78, 0.44]], -0.1, 0.12, K.low));
    put(box(0.2, 0.012, 0.13, K.satin, 0.005), 1.43, 0.6, 0.01); put(box(0.17, 0.014, 0.1, K.black, 0.005), 1.43, 0.602, 0.01);
    beam([1.43, 0.6, 0.01], [1.41, 0.72, 0.01], 0.02, 0.02, K.satin, 0.006); put(ball(0.034, 0.042, 0.03, K.black, 18), 1.408, 0.74, 0.01);
    for (const x of [1.22, 1.12]) { put(cyl(0.041, 0.041, 0.01, K.satin, 22), x, 0.582, 0.01); put(cyl(0.035, 0.035, 0.014, K.black, 22), x, 0.583, 0.01); }
    beam([0.8, 0.58, 0.02], [1.02, 0.65, 0.02], 0.035, 0.035, K.black, 0.014);

    put(box(2.75, 0.02, w * 2 - 0.14, K.floor), 0.9, 0.445, 0);

    for (const d of [-1, 1]) {
      const z = d * (w - 0.075);
      // Portes : appui de vitre, panneau, insert en tissu, accoudoir, poignée, haut-parleur.
      put(box(2.62, 0.045, 0.1, K.pad, 0.018), 0.83, 0.968, d * (w - 0.085));
      for (const [x0, x1] of [[0.66, 1.72], [-0.36, 0.57]]) {
        const L = x1 - x0, m = (x0 + x1) / 2;
        put(box(L, 0.52, 0.05, K.door, 0.02), m, 0.7, z);
        put(box(L * 0.74, 0.12, 0.02, K.fabric, 0.009), m - 0.03, 0.865, z - d * 0.024);
        put(box(L * 0.62, 0.055, 0.075, K.pad, 0.02), m - 0.05, 0.765, z - d * 0.045);
        put(box(0.11, 0.024, 0.018, K.satin, 0.008), x1 - 0.17, 0.868, z - d * 0.036);
        put(box(0.09, 0.012, 0.035, K.black, 0.004), x1 - 0.3, 0.794, z - d * 0.05);
        put(cyl(0.075, 0.075, 0.02, K.low, 26).rotateX(Math.PI / 2), x1 - 0.16, 0.58, z - d * 0.025);
      }
      // Joints de vitre.
      beam([1.5, H - 0.085, d * (w - 0.215)], [-0.1, H - 0.08, d * (w - 0.215)], 0.022, 0.03, K.black, 0.008);
      // Montants habillés clair, brancards de pavillon.
      beam([2.33, 0.93, d * (w - 0.1)], [1.47, H - 0.05, d * (w - 0.23)], 0.05, 0.075, K.pillar, 0.022);
      beam([1.52, H - 0.045, d * (w - 0.24)], [-0.12, H - 0.04, d * (w - 0.24)], 0.055, 0.075, K.roof, 0.024);
      beam([0.615, 0.5, d * (w - 0.075)], [0.615, 0.98, d * (w - 0.08)], 0.12, 0.06, K.door, 0.02);
      beam([0.615, 0.95, d * (w - 0.085)], [0.655, H - 0.05, d * (w - 0.225)], 0.1, 0.05, K.pillar, 0.02);
      beam([-0.37, 0.92, d * (w - 0.15)], [-0.1, H - 0.05, d * (w - 0.25)], 0.17, 0.1, K.pillar, 0.035);
      put(box(0.3, 0.56, 0.12, K.door, 0.03), -0.42, 0.7, d * (w - 0.15));
      // Ceintures avant.
      beam([0.6, 0.52, d * (w - 0.13)], [0.64, H - 0.21, d * (w - 0.2)], 0.042, 0.006, K.belt, 0.002);
      put(box(0.035, 0.05, 0.02, K.satin, 0.008), 0.64, H - 0.2, d * (w - 0.2));
      // Poignée de maintien, pare-soleil.
      const hx = 0.98, hy = H - 0.095, hz = d * (w - 0.285);
      beam([hx - 0.1, hy, hz], [hx + 0.1, hy, hz], 0.016, 0.02, K.pillar, 0.007);
      for (const q of [-0.1, 0.1]) beam([hx + q, hy, hz], [hx + q, H - 0.05, hz], 0.018, 0.02, K.pillar, 0.007);
      tilted(box(0.17, 0.018, 0.36, '#d8d0e6', 0.008), -0.16, 1.385, H - 0.062, d * 0.33);
    }
    // Pavillon, plafonnier, traverses de pare-brise et de lunette.
    put(box(1.62, 0.03, w * 2 - 0.46, K.roof, 0.012), 0.69, H - 0.025, 0);
    put(box(0.1, 0.02, 0.17, K.pillar, 0.008), 1.33, H - 0.048, 0); put(box(0.06, 0.022, 0.1, '#fffdf4', 0.008), 1.33, H - 0.05, 0);
    beam([1.5, H - 0.045, -(w - 0.24)], [1.5, H - 0.045, w - 0.24], 0.05, 0.07, K.roof, 0.022);
    beam([-0.1, H - 0.055, -(w - 0.25)], [-0.1, H - 0.055, w - 0.25], 0.06, 0.09, K.roof, 0.025);

    // Sièges avant : assise, dossier galbé, appuie-tête sur tiges (le sien ne bouche pas la vue arrière).
    for (const z of [D, 0.36]) {
      put(box(0.5, 0.13, 0.46, K.seat, 0.05), 0.98, 0.565, z); put(box(0.42, 0.02, 0.24, K.fabric, 0.009), 1.0, 0.632, z);
      const back = [box(0.13, 0.54, 0.46, K.seat, 0.055), at(box(0.02, 0.44, 0.23, K.fabric, 0.009), 0.064, 0.0, 0)];
      for (const d of [-1, 1]) back.push(at(box(0.1, 0.42, 0.075, K.seat, 0.035), 0.06, -0.04, d * 0.185), at(box(0.008, 0.42, 0.008, K.seam), 0.072, 0, d * 0.12));
      tilted(merge(back), 0.27, 0.655, 0.77, z);
      if (z === D) continue;
      for (const d of [-1, 1]) beam([0.575, 0.98, z + d * 0.055], [0.545, 1.09, z + d * 0.055], 0.012, 0.012, K.satin, 0.005);
      tilted(box(0.09, 0.15, 0.25, K.seat, 0.042), 0.2, 0.54, 1.135, z);
    }
    // Banquette et tablette arrière.
    put(box(0.46, 0.14, 1.26, K.seat, 0.05), 0.12, 0.565, 0);
    tilted(box(0.13, 0.5, 1.26, K.seat, 0.05), 0.3, -0.13, 0.75, 0);
    for (const z of [-0.36, 0, 0.36]) {
      tilted(box(0.02, 0.38, z ? 0.27 : 0.16, K.fabric, 0.009), 0.3, -0.066, 0.77, z);
      if (z) { for (const d of [-1, 1]) beam([-0.2, 0.96, z + d * 0.05], [-0.215, 1.03, z + d * 0.05], 0.012, 0.012, K.satin, 0.005); tilted(box(0.08, 0.1, 0.24, K.seat, 0.035), 0.2, -0.215, 1.05, z); }
    }
    put(box(0.34, 0.03, 1.36, K.pad, 0.012), -0.37, 0.93, 0);
    put(box(0.07, 0.56, 1.5, K.low, 0.025), -0.52, 0.7, 0);

    // Colonne de direction et commodos.
    beam([1.72, 0.79, D], [1.5, 0.872, D], 0.1, 0.12, K.pad, 0.035);
    for (const d of [-1, 1]) beam([1.55, 0.87, D + d * 0.05], [1.535, 0.895, D + d * 0.2], 0.022, 0.014, K.black, 0.006);

    // Le jour vient des vitres : tout s'assombrit vers le plancher.
    const all = merge(g), p = all.getAttribute('position'), c = all.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      const t = Math.max(0, Math.min(1, (p.getY(i) - 0.45) / 0.5)), f = 0.5 + 0.5 * t * t * (3 - 2 * t);
      c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
    }
    this.group.add(new Mesh(all, mat));

    // Volant à trois branches.
    const rim = (r: number, t: number, a0: number, arc: number, color: string) => paint(new TorusGeometry(r, t, 12, 48, arc).rotateZ(a0), color);
    const v: BufferGeometry[] = [rim(0.185, 0.0165, 0, Math.PI * 2, K.black), box(0.15, 0.115, 0.045, K.pad, 0.022), at(box(0.33, 0.034, 0.018, K.pad, 0.008), 0, 0.012, -0.006), at(box(0.055, 0.17, 0.018, K.pad, 0.008), 0, -0.09, -0.006), at(cyl(0.022, 0.022, 0.01, K.satin, 24).rotateX(Math.PI / 2), 0, 0.005, 0.022), at(box(0.036, 0.037, 0.038, C.lime, 0.01), 0, 0.185, 0)];
    for (const d of [-1, 1]) v.push(at(box(0.05, 0.05, 0.016, K.satin, 0.007), d * 0.105, 0.012, 0.004), at(box(0.034, 0.034, 0.016, K.black, 0.006), d * 0.105, 0.012, 0.008), rim(0.185, 0.0185, d > 0 ? -0.28 : Math.PI - 0.28, 0.56, K.low), at(box(0.012, 0.11, 0.02, K.satin, 0.005), d * 0.032, -0.105, 0));
    this.wheel.add(new Mesh(merge(v), mat));
    const tilt = new Group(); tilt.position.set(1.47, 0.872, D); tilt.rotation.set(0, -Math.PI / 2, 0); tilt.add(this.wheel); this.wheel.rotation.order = 'XYZ'; this.wheel.rotation.x = -0.42;
    this.group.add(tilt);

    // Compteurs et écran central, allumés.
    const face = (m: Mesh, x: number, y: number, z: number, lean: number) => { m.rotation.order = 'YXZ'; m.rotation.set(-lean, -Math.PI / 2, 0); m.position.set(x, y, z); this.group.add(m); };
    face(this.dials.mesh, 1.655, 0.963, D, 0.3);
    const nav = screen(0.2, 0.115, 480); face(nav.mesh, 1.6495, 0.944, M, -0.07); this.map(nav.g); nav.tex.needsUpdate = true;
    this.set(0, 0, 'P');
    this.group.visible = false;
  }

  set(deg: number, kmh: number, gear: string): void {
    this.wheel.rotation.z = -rad(deg);
    const v = Math.round(Math.abs(kmh)), key = `${v}${gear}`;
    if (key === this.shown) return;
    this.shown = key; this.drawDials(v, gear); this.dials.tex.needsUpdate = true;
  }
  /** Deux cadrans : hybride à gauche, vitesse à droite, rapport au milieu. */
  private drawDials(v: number, gear: string): void {
    const g = this.dials.g, W = g.canvas.width, H = g.canvas.height, R = H * 0.44, cy = H * 0.52;
    g.fillStyle = '#14122e'; g.fillRect(0, 0, W, H); g.lineCap = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const dial = (cx: number, part: number, hue: string) => {
      const a0 = Math.PI * 0.78, a1 = Math.PI * 2.22;
      g.lineWidth = 9; g.strokeStyle = '#3a3670'; g.beginPath(); g.arc(cx, cy, R - 8, a0, a1); g.stroke();
      g.strokeStyle = hue; g.beginPath(); g.arc(cx, cy, R - 8, a0, a0 + (a1 - a0) * Math.max(0.004, Math.min(1, part))); g.stroke();
      g.strokeStyle = '#a7a1dc'; g.lineWidth = 2.5;
      for (let i = 0; i <= 8; i++) { const a = a0 + ((a1 - a0) * i) / 8; g.beginPath(); g.moveTo(cx + Math.cos(a) * (R - 17), cy + Math.sin(a) * (R - 17)); g.lineTo(cx + Math.cos(a) * (R - 25), cy + Math.sin(a) * (R - 25)); g.stroke(); }
    };
    dial(W * 0.19, v ? 0.3 : 0.08, '#4fd1a5'); dial(W * 0.81, v / 160, '#8fd8f2');
    g.fillStyle = '#4fd1a5'; g.font = `600 30px ${FONT}`; g.fillText('ECO', W * 0.19, cy);
    g.fillStyle = '#ffffff'; g.font = `600 58px ${FONT}`; g.fillText(String(v), W * 0.81, cy - 3); g.font = `500 20px ${FONT}`; g.fillText('km/h', W * 0.81, cy + 38);
    g.fillStyle = C.lime; g.font = `600 84px ${FONT}`; g.fillText(gear, W * 0.5, cy - 12); g.fillStyle = '#a7a1dc'; g.font = `500 24px ${FONT}`; g.fillText('PRÊTE', W * 0.5, cy + 52);
  }
  private map(g: CanvasRenderingContext2D): void {
    const W = g.canvas.width, H = g.canvas.height;
    g.fillStyle = '#d5ecdf'; g.fillRect(0, 0, W, H); g.lineCap = 'round'; g.lineJoin = 'round';
    const way = (pts: number[][], w: number, c: string) => { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H))); g.stroke(); };
    way([[-0.1, 0.8], [0.3, 0.72], [0.7, 0.9], [1.1, 0.82]], 26, '#7cc8ea');
    for (const p of [[[0.2, -0.1], [0.28, 0.4], [0.2, 0.7]], [[0.28, 0.4], [0.6, 0.32], [1.1, 0.4]], [[0.6, 0.32], [0.66, 0.85], [0.6, 1.1]], [[0.6, 0.32], [0.55, -0.1]], [[0.82, 0.36], [0.88, -0.1]]]) way(p, 17, '#ffffff');
    way([[0.2, 0.7], [0.28, 0.4], [0.5, 0.345]], 9, '#4a44d4');
    g.fillStyle = '#ff7a3d'; g.beginPath(); g.arc(W * 0.5, H * 0.345, 13, 0, 7); g.fill();
    g.fillStyle = '#27235f'; g.fillRect(0, H - 48, W, 48); g.fillStyle = '#fff'; g.font = `600 27px ${FONT}`; g.textBaseline = 'middle'; g.fillText('Mende', 18, H - 23); g.textAlign = 'right'; g.fillText('8 °C', W - 18, H - 23);
  }
}
