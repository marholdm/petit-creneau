import ClipperLib from 'clipper-lib';
import {
  add, angleOf, bounds, boxesTouch, circlePoly, dist, inRings, mul, norm, overlapDepth, rectPoly, right, RingIndex, rng, sub, v,
  type Box, type Poly, type V2,
} from '../core/geometry.ts';
import { PARKED, type ParkedId } from '../core/car-spec.ts';
import {
  BAY, CATHEDRAL, PARK, RIVER, ROADS, ROUNDABOUT, SQUARE, STRIPS, WORLD,
  type Node, type Road, type Strip,
} from './plan.ts';

const S = 1000;
type Path = { X: number; Y: number }[];
const toPath = (p: Poly): Path => p.map((q) => ({ X: Math.round(q.x * S), Y: Math.round(q.z * S) }));
const toPoly = (p: Path): Poly => p.map((q) => ({ x: q.X / S, z: q.Y / S }));

/** Une surface : contour extérieur et trous. */
export interface Region { outer: Poly; holes: Poly[] }

function boolean(op: 'union' | 'diff' | 'inter', a: Poly[], b: Poly[] = []): Poly[] {
  const c = new ClipperLib.Clipper();
  c.AddPaths(a.map(toPath), ClipperLib.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b.map(toPath), ClipperLib.PolyType.ptClip, true);
  const sol: Path[] = new ClipperLib.Paths();
  const t = { union: ClipperLib.ClipType.ctUnion, diff: ClipperLib.ClipType.ctDifference, inter: ClipperLib.ClipType.ctIntersection }[op];
  const nz = ClipperLib.PolyFillType.pftNonZero;
  c.Execute(t, sol, nz, nz);
  return sol.map(toPoly);
}
function offset(rings: Poly[], r: number): Poly[] {
  const o = new ClipperLib.ClipperOffset(2, 0.02 * S);
  o.AddPaths(rings.map(toPath), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const sol: Path[] = new ClipperLib.Paths();
  o.Execute(sol, r * S);
  return sol.map(toPoly);
}
function stroke(line: Poly, hw: number, closed: boolean): Poly[] {
  const o = new ClipperLib.ClipperOffset(2, 0.02 * S);
  o.AddPath(toPath(line), ClipperLib.JoinType.jtRound, closed ? ClipperLib.EndType.etClosedLine : ClipperLib.EndType.etOpenRound);
  const sol: Path[] = new ClipperLib.Paths();
  o.Execute(sol, hw * S);
  return sol.map(toPoly);
}
/** Regroupe des anneaux en surfaces avec trous. */
export function toRegions(rings: Poly[]): Region[] {
  const area = (p: Poly) => p.reduce((s, q, i) => { const w = p[(i + 1) % p.length]; return s + q.x * w.z - w.x * q.z; }, 0) / 2;
  const outers = rings.filter((r) => area(r) > 0.05).map((outer) => ({ outer, holes: [] as Poly[], a: area(outer) }));
  outers.sort((p, q) => p.a - q.a);
  for (const h of rings.filter((r) => area(r) < -0.05)) {
    const host = outers.find((o) => inRings(h[0], [o.outer]) || inRings(h[1], [o.outer]));
    host?.holes.push(h);
  }
  return outers.map(({ outer, holes }) => ({ outer, holes }));
}

/** Arrondit une ligne brisée avec des arcs de cercle à chaque nœud. */
export function fillet(nodes: Node[], closed = false): Poly {
  const out: Poly = [];
  const N = nodes.length;
  for (let i = 0; i < N; i++) {
    const p = nodes[i];
    if (!closed && (i === 0 || i === N - 1)) { out.push(v(p.x, p.z)); continue; }
    const a = nodes[(i - 1 + N) % N], b = nodes[(i + 1) % N];
    const u = norm(sub(a, p)), w = norm(sub(b, p));
    const cos = Math.max(-1, Math.min(1, u.x * w.x + u.z * w.z));
    const half = Math.acos(cos) / 2;
    let t = (p.r ?? 10) / Math.tan(half);
    t = Math.min(t, dist(a, p) * 0.45, dist(b, p) * 0.45);
    const r = t * Math.tan(half);
    if (r < 0.5 || half > 1.55) { out.push(v(p.x, p.z)); continue; }
    const bis = norm(add(u, w));
    const c = add(p, mul(bis, r / Math.sin(half)));
    const p0 = add(p, mul(u, t)), p1 = add(p, mul(w, t));
    const a0 = angleOf(sub(p0, c));
    let da = angleOf(sub(p1, c)) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const steps = Math.max(3, Math.ceil(Math.abs(da) * r / 1.2));
    for (let k = 0; k <= steps; k++) {
      const q = a0 + (da * k) / steps;
      out.push(v(c.x + r * Math.cos(q), c.z + r * Math.sin(q)));
    }
  }
  return out;
}

export interface Slot {
  id: string;
  strip: Strip;
  kind: Strip['kind'];
  /** Centre de la place. */
  c: V2;
  /** Cap de la voiture une fois garée. */
  theta: number;
  /** Longueur et largeur du rectangle, dans l'axe de la voiture garée. */
  length: number;
  width: number;
  /** Côté du trottoir par rapport à la voiture garée (créneau) : +1 à droite. */
  kerbSide: 1 | -1;
}

export interface StripFrame {
  strip: Strip;
  road: Road;
  /** Origine : point de l'axe de la rue au début du tronçon. */
  o: V2;
  /** Direction du tronçon et normale vers le trottoir. */
  d: V2;
  n: V2;
  /** Distance de l'axe de la rue au trottoir, au fond des places. */
  kerb: number;
  depth: number;
}

const roadById = new Map(ROADS.map((r) => [r.id, r]));
export function stripFrame(id: string): StripFrame {
  const strip = STRIPS.find((s) => s.id === id);
  if (!strip) throw new Error(`Bande inconnue : ${id}`);
  const road = roadById.get(strip.road)!;
  const a = road.nodes[strip.seg], b = road.nodes[(strip.seg + 1) % road.nodes.length];
  const d = norm(sub(b, a));
  const nrm = mul(right(d), strip.side);
  const depth = strip.kind === 'parallel' ? BAY.parallelDepth : strip.kind === 'bataille' ? BAY.batailleDepth : BAY.epiDepth;
  return { strip, road, o: v(a.x, a.z), d, n: nrm, kerb: road.hw + depth, depth };
}
/** Point repéré par s (le long du tronçon) et q (distance à l'axe, vers le trottoir). */
export const onStrip = (f: StripFrame, s: number, q: number): V2 => add(f.o, add(mul(f.d, s), mul(f.n, q)));

/** Place en créneau de longueur donnée, centrée en s. */
export function parallelSlot(f: StripFrame, s: number, length: number, id = `${f.strip.id}-${s.toFixed(0)}`): Slot {
  const dir = mul(f.d, f.strip.flow);
  return {
    id, strip: f.strip, kind: 'parallel', c: onStrip(f, s, f.kerb - f.depth / 2), theta: angleOf(dir), length, width: f.depth,
    kerbSide: (f.strip.side * f.strip.flow) as 1 | -1,
  };
}

/** Places en épi ou en bataille d'une bande. */
export function baySlots(f: StripFrame): Slot[] {
  const { strip } = f;
  const out: Slot[] = [];
  const flow = mul(f.d, strip.flow);
  if (strip.kind === 'bataille') {
    const count = Math.floor((strip.to - strip.from) / BAY.batailleWidth);
    for (let i = 0; i < count; i++) {
      const s = strip.from + (i + 0.5) * BAY.batailleWidth;
      out.push({ id: `${strip.id}-${i}`, strip, kind: strip.kind, c: onStrip(f, s, f.kerb - f.depth / 2), theta: angleOf(f.n), length: f.depth, width: BAY.batailleWidth, kerbSide: 1 });
    }
    return out;
  }
  // Épi : la place est inclinée à 45°. « epi » se prend en avançant, « epi-arriere » en reculant.
  const step = BAY.epiWidth / Math.sin((BAY.epiAngle * Math.PI) / 180);
  const lean = strip.kind === 'epi' ? 1 : -1;
  const axis = norm(add(f.n, mul(flow, lean))); // de la chaussée vers le trottoir
  const L = 5.0;
  // Le coin de la place touche la bordure au fond.
  const reach = (L * Math.SQRT1_2 + BAY.epiWidth * Math.SQRT1_2) / 2;
  const count = Math.floor((strip.to - strip.from - 4.5) / step);
  for (let i = 0; i < count; i++) {
    const s = strip.from + 3.4 + i * step;
    const c = onStrip(f, s, f.kerb - reach + 0.12);
    const nose = strip.kind === 'epi' ? axis : mul(axis, -1);
    out.push({ id: `${strip.id}-${i}`, strip, kind: strip.kind, c, theta: angleOf(nose), length: L, width: BAY.epiWidth, kerbSide: 1 });
  }
  return out;
}

export interface House { c: V2; theta: number; w: number; d: number; floors: number; style: number; kind: 'house' | 'shop' | 'tower' }
export interface Prop { kind: 'tree' | 'lamp' | 'bollard' | 'bench' | 'planter' | 'bush' | 'cone'; at: V2; theta: number; size: number }
export interface Obstacle { poly: Poly; box: Box; tag: string }
export interface ParkedCar { kind: ParkedId; c: V2; theta: number; color: number }
export interface Walker { at: V2; theta: number; kind: number }

export interface Layout {
  roadLines: { road: Road; line: Poly }[];
  /** Anneaux de la chaussée, places comprises. */
  road: Poly[];
  oldTown: Region[];
  kerb: Region[];
  pavement: Region[];
  grass: Region[];
  paved: Region[];
  roadRegions: Region[];
  river: Region[];
  parapets: [V2, V2][];
  houses: House[];
  props: Prop[];
  walkers: Walker[];
  obstacles: Obstacle[];
}

export const obstacle = (poly: Poly, tag: string): Obstacle => ({ poly, box: bounds(poly), tag });

export const circleObstacle = (c: V2, r: number, tag: string): Obstacle => obstacle(circlePoly(c, r, 8), tag);

let cached: Layout | null = null;

export function cityLayout(): Layout {
  if (cached) return cached;
  const rand = rng(48);

  // 1. Chaussée : toutes les rues, coins de trottoir arrondis, puis places de parking.
  const roadLines = ROADS.map((road) => ({ road, line: fillet(road.nodes, road.closed) }));
  const strokes = roadLines.flatMap(({ road, line }) => stroke(line, road.hw, !!road.closed));
  const ringLine = circlePoly(ROUNDABOUT.c, ROUNDABOUT.r, 48);
  const island = circlePoly(ROUNDABOUT.c, ROUNDABOUT.r - ROUNDABOUT.hw, 40);
  strokes.push(...stroke(ringLine, ROUNDABOUT.hw, true));
  let road = boolean('union', strokes);
  road = offset(offset(road, 3), -3); // arrondit les angles de rue
  road = boolean('diff', road, [island]);
  const bays: Poly[] = STRIPS.map((s) => {
    const f = stripFrame(s.id);
    return [onStrip(f, s.from, f.road.hw - 0.6), onStrip(f, s.to, f.road.hw - 0.6), onStrip(f, s.to, f.kerb), onStrip(f, s.from, f.kerb)];
  });
  road = boolean('union', [...road, ...bays.map(orient)]);

  const roadIdx = new RingIndex(road);

  // 2. Le Lot, les ponts, les trottoirs et le reste.
  const world: Poly = [v(WORLD.minX, WORLD.minZ), v(WORLD.maxX, WORLD.minZ), v(WORLD.maxX, WORLD.maxZ), v(WORLD.minX, WORLD.maxZ)];
  const riverBand = stroke(fillet(RIVER.nodes.map((q) => ({ ...q, r: 40 }))), RIVER.width / 2, false);
  const riverIdx = new RingIndex(riverBand);
  const deck = offset(road, 2.4);
  const water = boolean('diff', boolean('inter', riverBand, [world]), deck);
  const kerbBand = boolean('diff', offset(road, 0.2), road);
  const pavement = boolean('diff', boolean('diff', deck, offset(road, 0.2)), []);
  const landRings = boolean('diff', boolean('diff', [world], deck), riverBand);
  // L'intérieur du boulevard est pavé, l'extérieur est en herbe.
  const ringRoad = roadLines.find((r) => r.road.id === 'ring')!.line;
  const inside = boolean('inter', landRings, [orient(ringRoad)]);
  const outside = boolean('diff', landRings, [orient(ringRoad)]);

  const oldLines = roadLines.filter((r) => r.road.old).flatMap(({ line }) => stroke(line, 6, false));
  const ringStroke = stroke(ringRoad, 3.25, true);
  const oldTown = boolean('diff', boolean('inter', boolean('inter', oldLines, [orient(ringRoad)]), road), ringStroke);

  const obstacles: Obstacle[] = [];
  const add2 = (poly: Poly, tag: string) => { obstacles.push(obstacle(poly, tag)); };

  // 3. Parapets le long de l'eau.
  const parapets: [V2, V2][] = [];
  for (const ring of water) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const l = dist(a, b);
      if (l < 0.05) continue;
      const edge = Math.min(a.x - WORLD.minX, WORLD.maxX - a.x, a.z - WORLD.minZ, WORLD.maxZ - a.z);
      if (edge < 0.5) continue;
      parapets.push([a, b]);
      add2(rectPoly(mul(add(a, b), 0.5), angleOf(sub(b, a)), l + 0.2, 0.35), 'parapet');
    }
  }

  // 4. Maisons, le long des rues puis en remplissage.
  const houses: House[] = [];
  const houseBoxes: { poly: Poly; box: Box }[] = [];
  const zone = (z: typeof SQUARE): Poly => [v(z.minX, z.minZ), v(z.maxX, z.minZ), v(z.maxX, z.maxZ), v(z.minX, z.maxZ)];
  const cath = rectPoly(CATHEDRAL.c, CATHEDRAL.theta, CATHEDRAL.length + 5, CATHEDRAL.width + 5);
  const reserved = [cath, zone(SQUARE), zone(PARK), rectPoly(v(-131.5, 9), 0, 46, 14)];
  const free = (poly: Poly, clearRoad: number, gap: number): boolean => {
    const box = bounds(poly, gap);
    if (box.minX < WORLD.minX + 4 || box.maxX > WORLD.maxX - 4 || box.minZ < WORLD.minZ + 4 || box.maxZ > WORLD.maxZ - 4) return false;
    for (const r of reserved) if (overlapDepth(poly, r) > 0) return false;
    for (const h of houseBoxes) if (boxesTouch(box, h.box) && overlapDepth(poly, h.poly) > -gap && overlapDepth(poly, h.poly) > 0) return false;
    const pts = densify(poly, 1.5);
    for (const p of pts) {
      if (roadIdx.has(p) || riverIdx.has(p)) return false;
      if (roadIdx.edge(p) < clearRoad) return false;
      if (riverIdx.edge(p) < 1.5) return false;
    }
    return true;
  };
  const push = (h: House, clear: number, gap = 0.1): boolean => {
    const poly = rectPoly(h.c, h.theta, h.d, h.w);
    if (!free(poly, clear, gap)) return false;
    houses.push(h);
    houseBoxes.push({ poly, box: bounds(poly) });
    add2(poly, 'maison');
    return true;
  };
  const centre = v(4, 0);
  for (const { road: r, line } of roadLines) {
    const pts = r.closed ? [...line, line[0]] : line;
    for (const side of [1, -1]) {
      let run = 2 + rand() * 3;
      let acc = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const l = dist(a, b), d = norm(sub(b, a)), nn = mul(right(d), side);
        while (run < acc + l) {
          const t = run - acc;
          const p = add(a, mul(d, t));
          const inTown = Math.hypot(p.x - centre.x, p.z - centre.z) < 78;
          const w = (inTown ? 5.6 : 7) + rand() * (inTown ? 2.4 : 3);
          const depth = inTown ? 7 + rand() * 1.5 : 7.5 + rand() * 2;
          const floors = inTown ? 2 + Math.floor(rand() * 2.4) : 1 + Math.floor(rand() * 2);
          let placed = false;
          // Les façades s'alignent au plus près du trottoir, derrière les places éventuelles.
          for (const back of [2.3, 4.4, 7.2]) {
            const c = add(p, mul(nn, r.hw + back + depth / 2));
            if (push({ c, theta: angleOf(mul(nn, -1)), w, d: depth, floors, style: Math.floor(rand() * 1e6), kind: inTown && rand() < 0.3 ? 'shop' : 'house' }, 2.1)) { placed = true; break; }
          }
          run += placed ? w + (inTown ? 0.12 : 1.6 + rand() * 3) : 1.2;
        }
        acc += l;
      }
    }
  }
  // Remplissage de l'arrière des îlots.
  for (let i = 0; i < 900; i++) {
    const c = v(WORLD.minX + rand() * (WORLD.maxX - WORLD.minX), WORLD.minZ + rand() * (WORLD.maxZ - WORLD.minZ));
    const inTown = Math.hypot(c.x - centre.x, c.z - centre.z) < 66;
    if (!inTown && rand() < 0.8) continue;
    push({ c, theta: (Math.floor(rand() * 4) * Math.PI) / 2 + 0.1, w: 6 + rand() * 2.5, d: 6 + rand() * 2.5, floors: inTown ? 2 + Math.floor(rand() * 2) : 1, style: Math.floor(rand() * 1e6), kind: 'house' }, 3.4, 0.4);
  }

  // 5. Cathédrale.
  add2(rectPoly(CATHEDRAL.c, CATHEDRAL.theta, CATHEDRAL.length, CATHEDRAL.width), 'cathédrale');

  // 6. Mobilier : lampadaires, potelets, arbres, bancs, jardinières.
  const props: Prop[] = [];
  const spots: V2[] = [];
  const canPlace = (p: V2, minRoad: number, minGap: number): boolean => {
    if (roadIdx.has(p) || riverIdx.has(p)) return false;
    if (roadIdx.edge(p) < minRoad || riverIdx.edge(p) < 1) return false;
    for (const q of spots) if (dist(p, q) < minGap) return false;
    const tiny = rectPoly(p, 0, 1.2, 1.2);
    for (const h of houseBoxes) if (overlapDepth(tiny, h.poly) > 0) return false;
    return overlapDepth(tiny, cath) <= 0;
  };
  const place = (kind: Prop['kind'], at: V2, theta: number, size: number, radius: number) => {
    props.push({ kind, at, theta, size });
    spots.push(at);
    if (radius > 0) add2(kind === 'bench' ? rectPoly(at, theta, 0.6, 1.8) : circlePoly(at, radius, 8), kind === 'tree' ? 'arbre' : kind === 'lamp' ? 'lampadaire' : kind === 'bollard' ? 'potelet' : 'mobilier');
  };
  for (const { road: r, line } of roadLines) {
    const pts = r.closed ? [...line, line[0]] : line;
    for (const side of [1, -1]) {
      let acc = 0, nextLamp = 6 + rand() * 6, nextTree = 3 + rand() * 4, nextBollard = 1;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], l = dist(a, b), d = norm(sub(b, a)), nn = mul(right(d), side);
        for (let t = 0; t < l; t += 0.5) {
          const s = acc + t, p = add(a, mul(d, t));
          const edge = (min: number): V2 | null => {
            // Cherche le bord du trottoir en partant de l'axe, pour passer derrière les places.
            for (let q = r.hw; q < r.hw + 6.5; q += 0.1) {
              const c = add(p, mul(nn, q + min));
              if (!roadIdx.has(c) && roadIdx.edge(c) >= min - 0.05) return c;
            }
            return null;
          };
          if (s > nextLamp && !r.old) {
            const c = edge(0.75);
            if (c && canPlace(c, 0.7, 6)) { place('lamp', c, angleOf(mul(nn, -1)), 1, 0.1); nextLamp = s + 20 + rand() * 4; }
          }
          if (s > nextTree && !r.old) {
            const c = edge(1.25);
            if (c && canPlace(c, 1.1, 4.2)) { place('tree', c, rand() * 6, 0.75 + rand() * 0.35, 0.22); nextTree = s + 8 + rand() * 7; }
          }
          if (r.old && s > nextBollard) {
            const c = edge(0.35);
            const nearBay = STRIPS.some((st) => { if (st.road !== r.id) return false; const f = stripFrame(st.id); const q = sub(p, f.o); const along = q.x * f.d.x + q.z * f.d.z; return st.side === side && along > st.from - 1.5 && along < st.to + 1.5; });
            if (c && !nearBay && canPlace(c, 0.3, 1.2)) place('bollard', c, 0, 1, 0.07);
            nextBollard = s + 1.8;
          }
        }
        acc += l;
      }
    }
  }
  // Place Urbain V, jardin et campagne autour.
  for (const [x, z] of [[-30, 15], [-30, 24], [-30, 33], [-17, 14], [-22, 39]]) if (canPlace(v(x, z), 1, 3)) place('tree', v(x, z), rand() * 6, 0.9, 0.22);
  for (const [x, z, t] of [[-27, 19, 0], [-27, 29, 0], [-18, 34, 1.57]]) if (canPlace(v(x, z), 1, 1.5)) place('bench', v(x, z), t, 1, 0.5);
  for (let i = 0; i < 46; i++) {
    const p = v(PARK.minX + rand() * (PARK.maxX - PARK.minX), PARK.minZ + rand() * (PARK.maxZ - PARK.minZ));
    if (canPlace(p, 2.2, 5)) place(rand() < 0.7 ? 'tree' : 'bush', p, rand() * 6, 0.9 + rand() * 0.5, 0.25);
  }
  for (let i = 0; i < 1500; i++) {
    const p = v(WORLD.minX + rand() * (WORLD.maxX - WORLD.minX), WORLD.minZ + rand() * (WORLD.maxZ - WORLD.minZ));
    if (inRings(p, [ringRoad]) && rand() < 0.5) continue;
    if (canPlace(p, 3, 5.5)) place(rand() < 0.75 ? 'tree' : 'bush', p, rand() * 6, 0.8 + rand() * 0.7, 0.25);
  }
  place('tree', v(ROUNDABOUT.c.x, ROUNDABOUT.c.z), 0, 1.5, 0.35);

  // 7. Petits passants sur les trottoirs.
  const walkers: Walker[] = [];
  for (const { road: r, line } of roadLines) {
    const pts = r.closed ? [...line, line[0]] : line;
    for (let i = 0; i < pts.length - 1; i++) {
      if (rand() > 0.3) continue;
      const a = pts[i], b = pts[i + 1], d = norm(sub(b, a)), side = rand() < 0.5 ? 1 : -1, nn = mul(right(d), side);
      for (let q = r.hw + 1.3; q < r.hw + 8; q += 0.3) {
        const c = add(mul(add(a, b), 0.5), mul(nn, q));
        if (canPlace(c, 1.25, 2.2)) { walkers.push({ at: c, theta: angleOf(mul(nn, -1)) + (rand() - 0.5), kind: Math.floor(rand() * 1e6) }); spots.push(c); add2(circlePoly(c, 0.3, 8), 'passant'); break; }
      }
    }
  }

  cached = {
    roadLines, road, oldTown: toRegions(oldTown), kerb: toRegions(kerbBand), pavement: toRegions(pavement),
    grass: toRegions(outside), paved: toRegions(inside), roadRegions: toRegions(road), river: toRegions(water),
    parapets, houses, props, walkers, obstacles,
  };
  return cached;
}

function orient(p: Poly): Poly {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.z - q.x * p[i].z; }
  return a < 0 ? [...p].reverse() : p;
}
function densify(p: Poly, step: number): Poly {
  const out: Poly = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], l = dist(a, b), k = Math.max(1, Math.ceil(l / step));
    for (let j = 0; j < k; j++) out.push(v(a.x + ((b.x - a.x) * j) / k, a.z + ((b.z - a.z) * j) / k));
  }
  return out;
}

/** Contour d'une voiture garée. */
export function parkedPoly(c: ParkedCar): Poly {
  const k = PARKED[c.kind];
  const hx = k.length / 2, hz = k.width / 2, cut = 0.22;
  const pts: [number, number][] = [[hx - cut * 1.6, -hz], [hx, -hz + cut * 1.6], [hx, hz - cut * 1.6], [hx - cut * 1.6, hz], [-hx + cut, hz], [-hx, hz - cut], [-hx, -hz + cut], [-hx + cut, -hz]];
  const co = Math.cos(c.theta), s = Math.sin(c.theta);
  return pts.map(([x, z]) => v(c.c.x + co * x - s * z, c.c.z + s * x + co * z));
}
