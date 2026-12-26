import {
  ExtrudeGeometry, Frustum, Group, Matrix4, Mesh, PerspectiveCamera, PlaneGeometry, Quaternion, ShaderMaterial, Shape, Sphere, SRGBColorSpace, Vector2, Vector3, WebGLRenderTarget,
  type BufferGeometry, type Material, type Scene, type WebGLRenderer,
} from 'three';
import type { CarSpec } from '../core/car-spec.ts';
import { rad } from '../core/geometry.ts';
import { at, ball, cyl, merge, paint } from './geo.ts';

/** Yeux du conducteur, repère de l'essieu arrière : assis à gauche, 1,22 m du sol. */
const EYE = new Vector3(0.95, 1.22, -0.36);
/** Au-delà, la brume a tout effacé. */
const FAR = 130;
const BLACK = '#26235f';

interface Mirror {
  /** Centre de la glace, et sa taille (m). */
  glass: Vector3; w: number; h: number;
  /** Fixation sur la voiture : portière ou pare-brise. */
  foot: Vector3;
  /** D'où part le reflet, et son réglage vers l'extérieur et vers le bas, en degrés. */
  eye: Vector3; out: number; down: number; hfov: number;
}
/** Réglage habituel : un filet de carrosserie côté intérieur, l'horizon dans le tiers haut. Glaces un peu plus grandes que les vraies. */
const mirrors = (s: CarSpec): Mirror[] => {
  const w = s.width / 2;
  const side = (d: 1 | -1): Mirror => ({ glass: new Vector3(1.85, 1.07, d * (w + 0.17)), w: 0.252, h: 0.21, foot: new Vector3(1.93, 0.97, d * (w - 0.03)), eye: new Vector3(1.72, 1.02, d * (w + 0.11)), out: d * 11, down: 9, hfov: 33 });
  return [side(-1), { glass: new Vector3(1.62, 1.31, -0.05), w: 0.29, h: 0.0935, foot: new Vector3(1.55, s.height - 0.05, -0.02), eye: new Vector3(1.5, 1.36, 0), out: 0, down: 3, hfov: 44 }, side(1)];
};

/** Plaque aux coins ronds, face avant en z1. */
function plate(w: number, h: number, r: number, z0: number, z1: number, bevel: number, color: string): BufferGeometry {
  const s = new Shape(), a = w / 2 - bevel, b = h / 2 - bevel;
  s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.absarc(a - r, -b + r, r, -Math.PI / 2, 0, false); s.lineTo(a, b - r); s.absarc(a - r, b - r, r, 0, Math.PI / 2, false);
  s.lineTo(-a + r, b); s.absarc(-a + r, b - r, r, Math.PI / 2, Math.PI, false); s.lineTo(-a, -b + r); s.absarc(-a + r, -b + r, r, Math.PI, Math.PI * 1.5, false);
  return paint(new ExtrudeGeometry(s, { depth: z1 - z0 - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 8 }).translate(0, 0, z0 + bevel), color);
}

/** Caméra au volant et rétroviseurs, fixés à la voiture : il faut tourner la tête pour les regarder. */
export class Cabin {
  readonly cam = new PerspectiveCamera(60, 1, 0.12, FAR);
  /** Rétros à accrocher à l'habitacle. */
  readonly group = new Group();
  /** Tête tournée, en radians : positif vers la droite. */
  look = 0;
  /** Déjà affiché une fois : plus rien à préparer. */
  ready = false;
  private yaw = 0;
  private readonly rear = new PerspectiveCamera(30, 1, 0.08, FAR);
  private readonly spec: Mirror[];
  private readonly targets: WebGLRenderTarget[];
  private readonly parts: Mesh[] = [];
  /** Rétros dans le champ à l'image précédente. */
  private seen: boolean[] = [false, false, false];
  private turn = 0;
  private rest = false;

  constructor(s: CarSpec, mats: { shell: Material; trim: Material }) {
    this.spec = mirrors(s);
    this.targets = this.spec.map((m, i) => {
      const t = new WebGLRenderTarget(i === 1 ? 520 : 400, i === 1 ? 168 : 333, { colorSpace: SRGBColorSpace, internalFormat: 'RGBA8', samples: 4 });
      // Même sortie que l'écran, donc mêmes shaders : sinon three.js en recompile un jeu complet pour les rétros, et l'image se fige.
      (t as WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
      return t;
    });
    this.spec.forEach((m, i) => this.build(m, i === 1, this.targets[i], mats));
  }

  private build(m: Mirror, inner: boolean, t: WebGLRenderTarget, mats: { shell: Material; trim: Material }): void {
    // La glace est tournée à mi-chemin entre les yeux et ce qu'elle montre, comme une vraie.
    const g = new Group(), toEye = EYE.clone().sub(m.glass).normalize(), a = Math.PI - rad(m.out);
    const back = new Vector3(Math.cos(a) * Math.cos(rad(m.down)), -Math.sin(rad(m.down)), Math.sin(a) * Math.cos(rad(m.down)));
    g.position.copy(m.glass); g.lookAt(m.glass.clone().add(toEye.add(back)));
    const add = (geo: BufferGeometry, mat: Material, to: Group) => { const q = new Mesh(geo, mat); this.parts.push(q); to.add(q); return q; };
    const r = m.h * 0.27;
    add(plate(m.w + 0.022, m.h + 0.022, r, -0.02, 0, 0.005, BLACK), mats.trim, g);
    add(plate(m.w + 0.03, m.h + 0.03, r, inner ? -0.034 : -0.1, -0.012, inner ? 0.01 : 0.03, BLACK), inner ? mats.trim : mats.shell, g);
    add(new PlaneGeometry(m.w, m.h), new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: t.texture }, size: { value: new Vector2(m.w, m.h) }, r: { value: r } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // Image inversée gauche-droite, comme dans un miroir ; coins ronds.
      fragmentShader: `varying vec2 vUv; uniform sampler2D map; uniform vec2 size; uniform float r;
        void main(){ vec2 q = abs((vUv - 0.5) * size) - size * 0.5 + r; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r, e = fwidth(d);
          gl_FragColor = vec4(texture2D(map, vec2(1.0 - vUv.x, vUv.y)).rgb, 1.0 - smoothstep(-e, 0.0, d)); }`,
    }), g).position.z = 0.002;
    this.group.add(g);
    // Bras jusqu'à la voiture.
    g.updateMatrix();
    const from = new Vector3(0, inner ? 0.01 : -m.h * 0.3, inner ? -0.03 : -0.05).applyMatrix4(g.matrix), d = m.foot.clone().sub(from), k = inner ? 0.009 : 0.03;
    const arm = cyl(k, k * 1.25, d.length(), BLACK, 14).applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.clone().normalize()));
    const mid = from.clone().add(m.foot).multiplyScalar(0.5);
    add(merge([at(arm, mid.x, mid.y, mid.z), at(ball(k * 1.5, k * 1.3, k * 1.7, BLACK, 14), m.foot.x, m.foot.y, m.foot.z)]), mats.trim, this.group);
  }
  dispose(): void {
    this.targets.forEach((t) => t.dispose());
    for (const p of this.parts) { p.geometry.dispose(); if (p.material instanceof ShaderMaterial) p.material.dispose(); }
  }

  /** Cadre la vue dans la zone libre de l'écran. */
  update(dt: number, body: Group, size: { w: number; h: number }, ins: { top: number; bottom: number; left: number; right: number }): void {
    this.yaw += (this.look - this.yaw) * Math.min(1, dt * 9);
    body.updateWorldMatrix(true, false);
    const eye = EYE.clone();
    // On se penche un peu en se retournant.
    eye.z += Math.max(0, Math.sin(Math.min(Math.abs(this.yaw), Math.PI))) * Math.sign(this.yaw) * 0.08;
    this.aim(this.cam, body, eye, this.yaw, -0.085);
    const fw = Math.max(60, size.w - ins.left - ins.right), fh = Math.max(60, size.h - ins.top - ins.bottom);
    const f = Math.max(fw / 2 / Math.tan(rad(fw > fh * 1.25 ? 41 : 36)), fh / 2 / Math.tan(rad(33)));
    const cx = ins.left + fw / 2, cy = ins.top + fh * 0.52, n = this.cam.near;
    this.cam.projectionMatrix.makePerspective((-cx / f) * n, ((size.w - cx) / f) * n, (cy / f) * n, (-(size.h - cy) / f) * n, n, this.cam.far);
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
  }
  private aim(c: PerspectiveCamera, body: Group, p: Vector3, yaw: number, pitch: number): void {
    const from = body.localToWorld(p.clone());
    const to = body.localToWorld(p.clone().add(new Vector3(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch))));
    c.position.copy(from); c.up.set(0, 1, 0); c.lookAt(to); c.updateMatrixWorld();
  }

  /**
   * Un seul reflet par image, à tour de rôle parmi les rétros dans le champ. Ceux qu'on ne regarde pas
   * ne coûtent rien, et un rétro seul est refait une image sur deux (tous, si l'appareil peine). Celui qui entre dans le champ est refait tout de suite, pour ne pas montrer une vieille image.
   */
  reflect(r: WebGLRenderer, scene: Scene, body: Group, all = false, slow = false): void {
    const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse));
    const now = this.spec.map((m) => view.intersectsSphere(new Sphere(body.localToWorld(m.glass.clone()), m.w / 2)));
    const list = [0, 1, 2].filter((i) => now[i] && (all || !this.seen[i]));
    this.rest = !list.length && !this.rest && (slow || now.filter(Boolean).length === 1);
    if (!list.length && !this.rest) for (let k = 1; k <= 3; k++) { const i = (this.turn + k) % 3; if (now[i]) { this.turn = i; list.push(i); break; } }
    this.seen = now;
    for (const i of list) {
      const m = this.spec[i];
      this.aim(this.rear, body, m.eye, Math.PI - rad(m.out), -rad(m.down));
      this.rear.aspect = m.w / m.h;
      this.rear.fov = (2 * Math.atan(Math.tan(rad(m.hfov) / 2) / this.rear.aspect) * 180) / Math.PI;
      this.rear.updateProjectionMatrix();
      r.setRenderTarget(this.targets[i]); r.render(scene, this.rear);
    }
    r.setRenderTarget(null);
  }
}
