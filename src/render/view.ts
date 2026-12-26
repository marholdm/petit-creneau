import {
  Fog, Group, Mesh as ThreeMesh, Color, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4, MeshBasicMaterial, MeshPhysicalMaterial, OctahedronGeometry, OrthographicCamera, PCFShadowMap,
  PMREMGenerator, Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer, type Mesh, type MeshStandardMaterial,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CarSpec } from '../core/car-spec.ts';
import { clamp, dirOf, rad, wrap, type Poly, type V2 } from '../core/geometry.ts';
import type { Pose } from '../core/vehicle.ts';
import type { ParkedCar, Slot } from '../city/layout.ts';
import { ANIMALS, Animal, type AnimalId } from './animals.ts';
import { PlayerCar, trimMaterial } from './car-mesh.ts';
import { CityMesh } from './city-mesh.ts';
import { Cabin } from './cabin.ts';
import { cut } from './cutaway.ts';
import { at, box, cone, cyl, merge } from './geo.ts';
import { Aids, Beacon, SlotMark, type AidFlags } from './overlays.ts';
import { C } from './palette.ts';

export interface Frame {
  pose: Pose; steer: number; wheel: number; kmh: number; ds: number; gear: string; accel: number;
  braking: boolean; kerbs: boolean[]; aids: AidFlags; good: boolean;
  /** Clignotant allumé à cet instant : -1 à gauche, 1 à droite. */
  blink: number;
}
export type Mode = 'iso' | 'top' | 'menu' | 'cabin';

/** Tout ce qui se dessine en 3D : scène, lumière, caméra. */
export class View {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly cam = new OrthographicCamera(-10, 10, 10, -10, 1, 420);
  readonly city: CityMesh;
  car!: PlayerCar;
  aids!: Aids;
  cabin!: Cabin;
  private wasInside = false;
  private readonly haze = new Fog('#bfe3f7', 1e6, 2e6);
  readonly beacon = new Beacon();
  mode: Mode = 'iso';
  /** Azimut voulu de la caméra (radians, de la cible vers la caméra). */
  azimuth = 0;
  zoom = 1;
  insets = { top: 0, bottom: 0, left: 0, right: 0 };
  /** Étendue visible au minimum (m). */
  span = { w: 15.5, h: 13.5 };
  time = 0;
  /** Le personnage du menu se tourne vers la caméra. */
  standeeFaces = false;
  private cones = new Group();
  private coneGeo = merge([at(box(0.42, 0.05, 0.42, C.orange, 0.02), 0, 0.03, 0), at(cone(0.16, 0.62, C.orange, 14), 0, 0.36, 0), at(cyl(0.075, 0.105, 0.13, C.cream, 14), 0, 0.4, 0)]);
  joy = 0;
  /** Axe de la rue, pour couper les maisons du bon côté. */
  axis: number | null = null;

  private trim: MeshStandardMaterial = trimMaterial();
  private driver: Animal | null = null;
  private standee: Animal | null = null;
  private animalMat: MeshPhysicalMaterial;
  private driverMat: MeshPhysicalMaterial;
  private slotMark: SlotMark | null = null;
  private slotAt: V2 | null = null;
  private sun = new DirectionalLight('#fff1dc', 2.35);
  private az = 0; private el = rad(47); private z = 1;
  private focus: V2 = { x: 0, z: 0 };
  private cutOn = 1;
  private head = 0;
  private size = { w: 1, h: 1 };
  private quality = 0;
  private bits: InstancedMesh;
  private parts: { p: Vector3; v: Vector3; life: number; max: number; s: number; c: Color }[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.scene.background = new Color(C.sky);
    // Toujours là, mais repoussée à l'infini hors de l'habitacle : l'ajouter en route recompilerait tous les shaders.
    this.scene.fog = this.haze;
    const pm = new PMREMGenerator(this.renderer);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const carPaint = new MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3, envMap: env, envMapIntensity: 0.55 });
    this.trim.envMap = env;
    this.animalMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 0.4, sheenColor: new Color('#ffe9f2'), sheenRoughness: 0.5, envMap: env, envMapIntensity: 0.5 });
    this.driverMat = this.animalMat.clone(); this.driverMat.transparent = true;
    this.env = env;
    this.city = new CityMesh({ body: carPaint, trim: this.trim });
    this.scene.add(this.city.group, this.beacon.group, this.cones);
    this.scene.add(new HemisphereLight('#fff6ea', '#a89be6', 1.75));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.04; this.sun.shadow.radius = 3.5;
    const sc = this.sun.shadow.camera; sc.near = 10; sc.far = 190;
    this.scene.add(this.sun, this.sun.target);
    this.bits = new InstancedMesh(new OctahedronGeometry(0.16), new MeshBasicMaterial({ color: '#ffffff' }), 140);
    this.bits.frustumCulled = false; this.bits.count = 0; this.bits.setColorAt(0, new Color('#fff'));
    this.scene.add(this.bits);
  }
  private env: MeshStandardMaterial['envMap'];

  setPlayer(spec: CarSpec, color: string, animal: AnimalId): void {
    if (this.car) this.scene.remove(this.car.group);
    if (this.aids) this.scene.remove(this.aids.group);
    this.car = new PlayerCar(spec, color, { trim: this.trim });
    this.car.group.traverse((o) => { const m = (o as Mesh).material as MeshPhysicalMaterial | undefined; if (m?.isMeshPhysicalMaterial) m.envMap = this.env; });
    this.driver = new Animal(animal, this.driverMat, false);
    this.driver.head.renderOrder = 21; // par-dessus les roues vues en transparence
    this.car.seat.add(this.driver.group);
    this.aids = new Aids(spec);
    this.cabin?.dispose(); this.cabin = new Cabin(spec, { shell: this.car.paintMat, trim: this.trim }); this.car.cockpit.group.add(this.cabin.group); this.wasInside = false;
    this.scene.add(this.car.group, this.aids.group);
  }
  /** Personnage debout à côté de la voiture (menu). */
  setStandee(id: AnimalId | null, at?: V2, theta = 0): void {
    if (this.standee) this.scene.remove(this.standee.group);
    this.standee = null;
    if (this.driver) this.driver.group.visible = !id;
    if (!id || !at) return;
    this.standee = new Animal(id, this.animalMat, true);
    this.standee.group.position.set(at.x, 0, at.z); this.standee.group.rotation.y = -theta; this.standee.group.scale.setScalar(1.25);
    this.scene.add(this.standee.group);
  }
  setLevel(parked: ParkedCar[], slot: Slot | null, noseIn = true): void {
    this.city.setParked(parked);
    this.setSlot(slot, noseIn);
    this.aids.clear(); this.aids.redraw(false);
  }
  setSlot(slot: Slot | null, noseIn = true): void {
    if (this.slotMark) this.scene.remove(this.slotMark.group);
    this.slotMark = slot ? new SlotMark(slot, noseIn) : null;
    this.slotAt = slot ? slot.c : null;
    if (this.slotMark) this.scene.add(this.slotMark.group);
  }

  /** Cônes de chantier des leçons. */
  setCones(polys: Poly[]): void {
    this.cones.clear();
    for (const p of polys) {
      const c = p.reduce((a, q) => ({ x: a.x + q.x / p.length, z: a.z + q.z / p.length }), { x: 0, z: 0 });
      const g = new Group();
      const base = new ThreeMesh(this.coneGeo, this.trim); base.castShadow = true; g.add(base);
      g.position.set(c.x, 0, c.z); this.cones.add(g);
    }
  }
  /** Portraits des animaux pour l'interface, rendus avec le même moteur. */
  portraits(): Record<AnimalId, string> {
    const out = {} as Record<AnimalId, string>, S = 224;
    const bg: Record<AnimalId, string> = { vache: '#e6f25c', nounours: '#62c9f0', hippo: '#ffb0d0', chouette: '#ffc56b' };
    const cam = new OrthographicCamera(-0.68, 0.68, 0.7, -0.66, 0.1, 20);
    cam.position.set(4, 1.5, 1.5); cam.lookAt(0, 0.98, 0);
    this.renderer.setPixelRatio(1); this.renderer.setSize(S, S, false);
    for (const { id } of ANIMALS) {
      const sc = new Scene(); sc.background = new Color(bg[id]);
      const sun = new DirectionalLight('#fff1dc', 2.2); sun.position.set(3, 5, 4);
      const a = new Animal(id, this.animalMat, true); a.group.rotation.y = 0.05;
      sc.add(new HemisphereLight('#fff6ea', '#b9a8f0', 1.9), sun, a.group);
      this.renderer.render(sc, cam);
      out[id] = this.renderer.domElement.toDataURL('image/png');
    }
    return out;
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, [2, 1.5, 1.1, 0.85][this.quality]));
    this.renderer.setSize(w, h, false);
  }
  /** Allège le rendu quand l'appareil ne suit pas. Renvoie faux s'il n'y a plus rien à gagner. */
  degrade(): boolean {
    if (this.quality >= 3) return false;
    this.quality++;
    if (this.quality === 2) { this.sun.shadow.mapSize.set(1024, 1024); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    if (this.quality === 3) this.sun.castShadow = false;
    this.resize(this.size.w, this.size.h);
    return true;
  }
  /** Place la caméra d'un coup, sans transition. */
  snap(pose: Pose): void {
    this.focus = this.wantFocus(pose); this.az = this.azimuth; this.z = this.zoom;
    this.el = this.wantEl(); this.cutOn = this.mode === 'iso' ? 1 : 0;
  }
  private wantEl(): number { return this.mode === 'top' ? rad(89.9) : this.mode === 'menu' ? rad(27) : rad(47); }
  private wantFocus(p: Pose): V2 {
    const u = dirOf(p.theta), c = { x: p.x + u.x * 1.35, z: p.z + u.z * 1.35 };
    if (!this.slotAt) return c;
    const dx = this.slotAt.x - c.x, dz = this.slotAt.z - c.z, d = Math.hypot(dx, dz) || 1;
    const k = Math.min(d * 0.42, 3.6) / d;
    return { x: c.x + dx * k, z: c.z + dz * k };
  }

  /** Projette un point du monde en pixels. */
  project(p: V2, y = 0): { x: number; y: number } {
    const v = new Vector3(p.x, y, p.z).project(this.cam);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  burst(at: V2, y: number, colors: string[], n = 14, power = 3): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, s = power * (0.4 + Math.random() * 0.8);
      this.parts.push({ p: new Vector3(at.x, y, at.z), v: new Vector3(Math.cos(a) * s, 2 + Math.random() * power * 1.4, Math.sin(a) * s), life: 0, max: 0.7 + Math.random() * 0.8, s: 0.6 + Math.random() * 0.9, c: new Color(colors[i % colors.length]) });
    }
  }

  update(dt: number, f: Frame): void {
    this.time += dt;
    const t = this.time;
    this.joy = Math.max(0, this.joy - dt * 0.35);
    this.car.update(f.pose, f.steer, f.ds, { brake: f.braking, reverse: f.gear === 'R', blink: f.blink }, f.kerbs, f.accel, dt);
    // Le conducteur regarde où il va : derrière en marche arrière, vers le virage sinon.
    const look = f.gear === 'R' ? 2.45 - clamp(f.steer, -0.4, 0.4) * 0.6 : clamp(f.steer * 0.9, -0.6, 0.6);
    this.head += (look - this.head) * Math.min(1, dt * 7);
    if (this.driver) { this.driver.head.rotation.y = -this.head; this.driver.head.position.y = Math.sin(t * 2.1) * 0.012 + Math.abs(Math.sin(t * 9)) * 0.22 * this.joy; }
    if (this.standee) { if (this.standeeFaces) this.standee.group.rotation.y = -(this.az + 0.25); this.standee.head.rotation.z = Math.sin(t * 1.6) * 0.05; this.standee.group.position.y = Math.abs(Math.sin(t * 2.4)) * 0.05; }
    this.aids.update(f.pose, f.steer, f.gear, f.aids);
    this.slotMark?.update(t, f.good);
    this.beacon.update(t);

    // Particules.
    const m = new Matrix4(), q = new Quaternion(), sc = new Vector3(), ax = new Vector3(0.4, 1, 0.2).normalize();
    this.parts = this.parts.filter((p) => (p.life += dt) < p.max).slice(-140);
    this.parts.forEach((p, i) => { p.v.y -= 9 * dt; p.p.addScaledVector(p.v, dt); if (p.p.y < 0.1) { p.p.y = 0.1; p.v.y *= -0.35; } const s = p.s * (1 - p.life / p.max); m.compose(p.p, q.setFromAxisAngle(ax, p.life * 9 + i), sc.set(s, s, s)); this.bits.setMatrixAt(i, m); this.bits.setColorAt(i, p.c); });
    this.bits.count = this.parts.length; this.bits.instanceMatrix.needsUpdate = true; if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;

    this.moveCamera(dt, f.pose);
    const inside = this.mode === 'cabin';
    if (inside !== this.wasInside) {
      this.wasInside = inside; this.car.inside(inside); this.aids.inside = inside; this.city.refresh();
      this.haze.near = inside ? 45 : 1e6; this.haze.far = inside ? 125 : 2e6; this.scene.background = inside ? this.haze.color : new Color(C.sky);
      this.fresh = true;
    }
    if (inside) { this.car.cockpit.set(f.wheel, f.kmh, f.gear, f.blink); this.car.cockpit.locate(f.pose, this.slotAt); this.cabin.update(dt, this.car.bodyGroup, this.size, this.insets); }
    // Portée des ombres : le cadre du soleil vu en biais, et de la marge entre deux tris.
    this.city.update(this.focus, inside ? 88 : 46 / Math.min(1, this.z), t, this.joy, this.sun.shadow.camera.right * 1.55 + 9);
  }

  private moveCamera(dt: number, pose: Pose): void {
    const k = 1 - Math.exp(-dt * 4.2);
    const w = this.wantFocus(pose);
    this.focus.x += (w.x - this.focus.x) * k; this.focus.z += (w.z - this.focus.z) * k;
    this.az += wrap(this.azimuth - this.az) * k;
    this.el += (this.wantEl() - this.el) * k;
    this.z += (this.zoom - this.z) * k;
    const ins = this.insets, fw = Math.max(60, this.size.w - ins.left - ins.right), fh = Math.max(60, this.size.h - ins.top - ins.bottom);
    const wpp = Math.max(this.span.w / fw, this.span.h / fh) / this.z; // mètres par pixel
    const cx = ins.left + fw / 2, cy = ins.top + fh / 2;
    this.cam.left = -cx * wpp; this.cam.right = (this.size.w - cx) * wpp;
    this.cam.top = cy * wpp; this.cam.bottom = -(this.size.h - cy) * wpp;
    const ce = Math.cos(this.el), se = Math.sin(this.el), ca = Math.cos(this.az), sa = Math.sin(this.az);
    const D = 170;
    this.cam.position.set(this.focus.x + ca * ce * D, 0.4 + se * D, this.focus.z + sa * ce * D);
    this.cam.up.set(-se * ca, ce, -se * sa);
    this.cam.lookAt(this.focus.x, 0.4, this.focus.z);
    this.cam.updateProjectionMatrix();

    // Découpe des maisons devant la rue.
    const u = dirOf(this.axis ?? pose.theta);
    cut.uFocus.value.set(this.focus.x, this.focus.z);
    cut.uAxis.value.set(u.x, u.z);
    cut.uCam.value.set(ca * ce, se, sa * ce);
    const diag = Math.hypot(fw, fh) * wpp;
    cut.uHalf.value = Math.min(26, diag * 0.42); cut.uRadius.value = 8.5;
    this.cutOn += ((this.mode === 'iso' ? 1 : 0) - this.cutOn) * k;
    cut.uOn.value = this.mode === 'menu' || this.mode === 'cabin' ? 0 : ce > 0.06 ? 1 : 0;

    // Soleil : toujours un peu derrière l'épaule gauche de la caméra, ombres courtes.
    const sa2 = this.az + 0.95, S = 95;
    this.sun.position.set(this.focus.x + Math.cos(sa2) * S * 0.52, S * 0.85, this.focus.z + Math.sin(sa2) * S * 0.52);
    this.sun.target.position.set(this.focus.x, 0, this.focus.z);
    const r = this.mode === 'cabin' ? 30 : clamp(diag * 0.62, 14, 60), sc = this.sun.shadow.camera;
    if (Math.abs(sc.right - r) > 0.5) { sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.updateProjectionMatrix(); }
  }
  /** Prépare la vue conducteur sans bloquer la page. */
  async warm(): Promise<void> {
    await Promise.race([this.renderer.compileAsync(this.scene, this.cabin.cam), new Promise((ok) => setTimeout(ok, 5000))]);
  }
  private fresh = false;
  render(): void {
    const r = this.renderer;
    if (this.mode !== 'cabin') { r.shadowMap.autoUpdate = true; r.render(this.scene, this.cam); return; }
    // Les ombres ne sont calculées qu'une fois par image, puis servent aussi aux rétros.
    r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true;
    this.car.inside(false); this.car.seat.visible = false;
    this.cabin.reflect(r, this.scene, this.car.bodyGroup, this.fresh, this.quality > 0); this.fresh = false;
    this.car.inside(true);
    r.render(this.scene, this.cabin.cam);
  }
}

/** Azimut d'une vue isométrique placée derrière la voiture, du côté opposé à la place. */
export const isoAzimuth = (heading: number, side: 1 | -1): number => heading + Math.PI + side * rad(38);
export const topAzimuth = (heading: number): number => heading + Math.PI;
