import {
  Group, Mesh, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderTarget,
  type BufferGeometry, type Material, type WebGLRenderer,
} from 'three';
import type { CarSpec } from '../core/car-spec.ts';
import { rad } from '../core/geometry.ts';
import { at, box, capsule, cyl, merge, torus } from './geo.ts';
import { C } from './palette.ts';

/** Yeux du conducteur, repère de l'essieu arrière : assis à gauche, 1,22 m du sol. */
const EYE = new Vector3(0.95, 1.22, -0.36);

interface Mirror { pos: Vector3; /** Vers l'extérieur et vers le bas, en degrés. */ out: number; down: number; hfov: number; aspect: number }
/** Réglage habituel : un filet de carrosserie côté intérieur, l'horizon dans le tiers haut. */
const mirrors = (s: CarSpec): Mirror[] => [
  { pos: new Vector3(1.72, 1.02, -(s.width / 2 + 0.11)), out: -11, down: 9, hfov: 33, aspect: 1.2 },
  { pos: new Vector3(1.5, 1.36, 0), out: 0, down: 4, hfov: 44, aspect: 3.1 },
  { pos: new Vector3(1.72, 1.02, s.width / 2 + 0.11), out: 11, down: 9, hfov: 33, aspect: 1.2 },
];

/** Habitacle : planche de bord, montants, sièges et volant qui tourne. */
export class Cockpit {
  readonly group = new Group();
  private readonly wheel = new Group();
  constructor(s: CarSpec, mat: Material) {
    const g: BufferGeometry[] = [], dark = '#3a3580', mid = '#4d47a0', soft = '#6a64bd', H = s.height, w = s.width / 2;
    const put = (q: BufferGeometry, x: number, y: number, z: number) => g.push(at(q, x, y, z));
    /** Montant entre deux points. */
    const bar = (a: [number, number, number], b: [number, number, number], r: number, color: string) => {
      const A = new Vector3(...a), B = new Vector3(...b), d = B.clone().sub(A), q = capsule(r, d.length(), color, 8);
      q.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()));
      put(q, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    };
    put(box(2.72, 0.04, w * 2 - 0.12, dark), 0.94, 0.995, 0);
    put(box(0.5, 0.16, w * 2 - 0.16, mid, 0.07), 2.08, 0.94, 0);
    put(box(0.26, 0.12, 0.46, dark, 0.05), 1.93, 1.0, -0.36);
    put(box(0.05, 0.17, 0.3, dark, 0.02), 1.86, 0.99, 0.06); put(box(0.01, 0.13, 0.25, '#8fd8f2'), 1.832, 0.995, 0.06);
    for (const d of [-1, 1]) {
      bar([2.3, 0.98, d * (w - 0.12)], [1.5, H - 0.06, d * (w - 0.24)], 0.035, soft);
      bar([1.5, H - 0.06, d * (w - 0.24)], [-0.1, H - 0.05, d * (w - 0.24)], 0.035, soft);
      bar([0.62, 0.98, d * (w - 0.09)], [0.66, H - 0.06, d * (w - 0.23)], 0.045, soft);
      bar([-0.42, 0.98, d * (w - 0.17)], [-0.08, H - 0.07, d * (w - 0.27)], 0.075, soft);
      put(box(2.7, 0.07, 0.08, mid, 0.03), 0.9, 1.0, d * (w - 0.09));
      put(box(0.13, 0.22, 0.27, mid, 0.05), -0.22, 1.05, d * 0.36);
    }
    put(box(0.13, 0.24, 0.27, mid, 0.05), 0.5, 1.12, 0.36); put(box(0.14, 0.2, 0.48, soft, 0.05), 0.52, 0.98, 0.36);
    bar([1.5, H - 0.05, -(w - 0.24)], [1.5, H - 0.05, w - 0.24], 0.04, soft);
    bar([-0.08, H - 0.06, -(w - 0.27)], [-0.08, H - 0.06, w - 0.27], 0.04, soft);
    put(box(1.55, 0.03, w * 2 - 0.5, '#f3e6dc'), 0.7, H - 0.02, 0);
    this.group.add(new Mesh(merge(g), mat));
    const v: BufferGeometry[] = [torus(0.185, 0.017, C.ink), cyl(0.055, 0.055, 0.03, soft, 16).rotateX(Math.PI / 2), box(0.34, 0.035, 0.014, mid), at(box(0.04, 0.17, 0.014, mid), 0, -0.09, 0), at(box(0.05, 0.04, 0.045, C.lime, 0.01), 0, 0.185, 0)];
    this.wheel.add(new Mesh(merge(v), mat));
    const tilt = new Group(); tilt.position.set(1.52, 0.9, -0.36); tilt.rotation.set(0, -Math.PI / 2, 0); tilt.add(this.wheel); this.wheel.rotation.order = 'XYZ'; this.wheel.rotation.x = -0.42;
    this.group.add(tilt);
    this.group.visible = false;
  }
  turn(deg: number): void { this.wheel.rotation.z = -rad(deg); }
}

/** Caméra au volant et rétroviseurs. */
export class Cabin {
  readonly cam = new PerspectiveCamera(60, 1, 0.12, 260);
  /** Tête tournée, en radians : positif vers la droite. */
  look = 0;
  /** Déjà affiché une fois : plus rien à préparer. */
  ready = false;
  private yaw = 0;
  private readonly rear = new PerspectiveCamera(30, 1, 0.08, 200);
  private readonly targets: WebGLRenderTarget[];
  private readonly spec: Mirror[];
  private readonly overlay = new Scene();
  private readonly flatCam = new OrthographicCamera(0, 1, 0, 1, -1, 1);
  private readonly glass: Mesh<PlaneGeometry, ShaderMaterial>[];
  private turn = 0;

  constructor(s: CarSpec) {
    this.spec = mirrors(s);
    this.targets = this.spec.map((m) => new WebGLRenderTarget(m.aspect > 2 ? 520 : 400, m.aspect > 2 ? 168 : 333, { colorSpace: SRGBColorSpace, internalFormat: 'RGBA8', samples: 4 }));
    // Même sortie que l'écran, donc mêmes shaders : sinon three.js en recompile un jeu complet pour les rétros, et l'image se fige.
    for (const t of this.targets) (t as WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.glass = this.targets.map((t) => {
      const q = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
        transparent: true, depthTest: false, depthWrite: false, side: 2,
        uniforms: { map: { value: t.texture }, size: { value: new Vector2(1, 1) } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // Image inversée gauche-droite, comme dans un miroir ; coins ronds et coque sombre.
        fragmentShader: `varying vec2 vUv; uniform sampler2D map; uniform vec2 size;
          float rr(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
          void main(){ vec2 p = (vUv - 0.5) * size; float r = min(size.x, size.y) * 0.26;
            float d = rr(p, size * 0.5 - 1.0, r), k = rr(p, size * 0.5 - 6.0, r - 5.0);
            vec3 c = mix(texture2D(map, vec2(1.0 - vUv.x, vUv.y)).rgb, vec3(0.149, 0.137, 0.373), smoothstep(-0.8, 0.8, k));
            gl_FragColor = vec4(c, 1.0 - smoothstep(-0.8, 0.8, d));
          }`,
      }));
      q.frustumCulled = false; this.overlay.add(q);
      return q;
    });
  }
  dispose(): void { this.targets.forEach((t) => t.dispose()); this.glass.forEach((g) => { g.geometry.dispose(); g.material.dispose(); }); }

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

  /** Prépare les shaders propres aux rétros. */
  warm(r: WebGLRenderer): Promise<unknown> { return r.compileAsync(this.overlay, this.flatCam); }
  /** Un rétro par image, à tour de rôle : trois reflets pour le prix d'un. */
  reflect(r: WebGLRenderer, scene: Scene, body: Group, all = false): void {
    for (const i of all ? [0, 1, 2] : [this.turn = (this.turn + 1) % 3]) {
      const m = this.spec[i];
      this.aim(this.rear, body, m.pos, Math.PI - rad(m.out), -rad(m.down));
      this.rear.aspect = m.aspect;
      this.rear.fov = (2 * Math.atan(Math.tan(rad(m.hfov) / 2) / m.aspect) * 180) / Math.PI;
      this.rear.updateProjectionMatrix();
      r.setRenderTarget(this.targets[i]); r.render(scene, this.rear);
    }
    r.setRenderTarget(null);
  }
  draw(r: WebGLRenderer, size: { w: number; h: number }, ins: { top: number; bottom: number; left: number; right: number }): void {
    this.flatCam.right = size.w; this.flatCam.top = 0; this.flatCam.bottom = size.h; this.flatCam.updateProjectionMatrix();
    const fw = size.w - ins.left - ins.right, fh = size.h - ins.top - ins.bottom;
    // Grand écran : rétros dans les coins, de part et d'autre du tableau de bord. Sinon juste au-dessus.
    const corner = size.w >= 1280 && size.h > 600;
    const w = corner ? Math.min(300, (size.w - 800) / 2 - 24) : Math.min(230, fw * 0.31, fh * 0.55), h = w / 1.2;
    const y = corner ? size.h - h / 2 - 16 : size.h - ins.bottom - h / 2 - 2, gap = corner ? 16 : 8;
    const iw = Math.min(330, fw * 0.4), ih = iw / 3.1;
    const put = (i: number, x: number, yy: number, ww: number, hh: number) => { const g = this.glass[i]; g.position.set(x, yy, 0); g.scale.set(ww, -hh, 1); (g.material.uniforms.size.value as Vector2).set(ww, hh); };
    put(0, ins.left + gap + w / 2, y, w, h); put(2, size.w - ins.right - gap - w / 2, y, w, h);
    put(1, ins.left + fw * (size.w >= 900 ? 0.56 : 0.5), ins.top + ih / 2 + 4, iw, ih);
    const auto = r.autoClear; r.autoClear = false; r.render(this.overlay, this.flatCam); r.autoClear = auto;
  }
}
