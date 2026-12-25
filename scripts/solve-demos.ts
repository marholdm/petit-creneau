/**
 * Cherche, pour chaque niveau et chaque monte de pneus, une manœuvre qui marche vraiment
 * (sans toucher ni voiture ni trottoir), sur le même modèle physique que le jeu.
 * Résultat dans src/game/demos.json : il sert aux démos, à l'objectif de coups et aux tests.
 */
import { writeFileSync } from 'node:fs';
import { SPECS, bodyOutline, maxSteer, type CarSpec } from '../src/core/car-spec.ts';
import { bounds, overlapDepth, toLocal, wrap, type Poly } from '../src/core/geometry.ts';
import { Vehicle, advance, bodyAt, type Pose } from '../src/core/vehicle.ts';
import { World } from '../src/core/world.ts';
import { idealPose, inspect } from '../src/core/parking.ts';
import { cityLayout } from '../src/city/layout.ts';
import { LEVELS, buildScene, type LevelDef, type Scene } from '../src/game/levels.ts';
import { countMoves, type Move } from '../src/game/script.ts';

const city = cityLayout();

/** w fixe (nombre) ou libre entre deux bornes ; d entre deux bornes signées. */
interface Gene { w: number | [number, number]; d: [number, number] }

function templates(def: LevelDef, scene: Scene): Gene[][] {
  const s = scene.side;
  const kind = scene.slot!.kind;
  if (kind === 'parallel') {
    const base: Gene[] = [{ w: 0, d: [4, 18] }, { w: s, d: [-6, -0.4] }, { w: 0, d: [-3, 0] }, { w: -s, d: [-6, -0.4] }];
    const end: Gene = { w: 0, d: [0, 1.5] };
    const fwd: Gene = { w: s, d: [0.05, 1.6] }, back: Gene = { w: -s, d: [-1.6, -0.05] };
    const out = [[...base, end]];
    for (let k = 1; k <= 5; k++) out.push([...base, ...Array.from({ length: k }, () => [fwd, back]).flat(), end]);
    return out;
  }
  if (def.id === 'epi-avant') return [[{ w: 0, d: [0, 9] }, { w: s, d: [0.5, 7] }, { w: 0, d: [0, 9] }]];
  if (def.id === 'epi-arriere') return [[{ w: 0, d: [4, 18] }, { w: s, d: [-7, -0.5] }, { w: 0, d: [-9, 0] }]];
  if (def.id === 'bataille-arriere') return [[{ w: 0, d: [4, 18] }, { w: s, d: [-9, -1] }, { w: 0, d: [-6, 0] }], [{ w: 0, d: [3, 14] }, { w: -s, d: [0.3, 4] }, { w: s, d: [-9, -1] }, { w: 0, d: [-6, 0] }]];
  const f: Gene[] = [{ w: 0, d: [0, 11] }, { w: s, d: [1, 8] }];
  return [[...f, { w: 0, d: [0, 5] }], [...f, { w: -s, d: [-4, -0.3] }, { w: s, d: [0.2, 6] }, { w: 0, d: [0, 5] }]];
}

function rand(): number { return Math.random(); }
const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());

function solve(def: LevelDef, spec: CarSpec): { moves: Move[]; cost: number } {
  const scene = buildScene(def);
  const slot = scene.slot!;
  const world = new World(city.obstacles, city.road);
  world.setDynamic(scene.obstacles);
  const area = bounds([scene.spawn, slot.c], 26);
  const near = world.near(area);
  const base = bodyOutline(spec);
  const inflate = (m: number): Poly => base.map((p) => { const cx = 1.34; const dx = p.x - cx; return { x: cx + dx * (1 + m / 1.975), z: p.z * (1 + m / 0.8475) }; });
  const sMax = maxSteer(spec);
  const goal = idealPose(spec, slot, scene.noseIn);
  const car = new Vehicle(spec);
  // Dépasse un peu la ligne de trottoir : sert de garde-fou quand on n'est pas sur une bande droite.
  const kerbCost = (pose: Pose, w: number): number => {
    car.wheelDeg = w * car.wheelMax;
    let c = 0;
    for (const pts of car.tyrePoints(pose)) for (const p of pts) if (!world.onRoad(p)) c++;
    return c;
  };
  const run = (moves: Move[], margin: number): number => {
    const outline = inflate(margin);
    let pose = scene.spawn, cost = 0;
    for (const m of moves) {
      const n = Math.max(1, Math.ceil(Math.abs(m.d) / 0.12));
      for (let i = 0; i < n; i++) {
        pose = advance(spec, pose, m.w * sMax, m.d / n);
        const body = bodyAt(outline, pose), box = bounds(body);
        for (const o of near) {
          if (o.box.minX > box.maxX || o.box.maxX < box.minX || o.box.minZ > box.maxZ || o.box.maxZ < box.minZ) continue;
          const d = overlapDepth(body, o.poly);
          if (d > 0) cost += 1.5 + 12 * d;
        }
        cost += 0.9 * kerbCost(pose, m.w);
      }
      cost += 0.012 * Math.abs(m.d);
    }
    const l = toLocal(goal, goal.theta, pose);
    const a = Math.abs(wrap(pose.theta - goal.theta));
    cost += 26 * a + 9 * Math.abs(l.z) + (slot.kind === 'parallel' ? 2.2 : 3) * Math.abs(l.x);
    return cost;
  };
  let best = { moves: [] as Move[], cost: Infinity };
  for (const tpl of templates(def, scene)) {
    const lo: number[] = [], hi: number[] = [];
    for (const g of tpl) { lo.push(g.d[0]); hi.push(g.d[1]); }
    const decode = (x: number[]): Move[] => tpl.map((g, i) => ({ w: g.w as number, d: Math.max(lo[i], Math.min(hi[i], x[i])) }));
    let tplBest = { x: [] as number[], c: Infinity };
    for (let restart = 0; restart < 26; restart++) {
      let x = lo.map((l, i) => l + rand() * (hi[i] - l));
      let c = run(decode(x), 0.09);
      for (let k = 0; k < 120; k++) { const y = lo.map((l, i) => l + rand() * (hi[i] - l)); const cy = run(decode(y), 0.09); if (cy < c) { x = y; c = cy; } }
      let sigma = 0.25;
      const it = 700 + 250 * tpl.length;
      for (let k = 0; k < it; k++) {
        const all = rand() < 0.4;
        const j = Math.floor(rand() * x.length), j2 = Math.floor(rand() * x.length);
        const y = x.map((q, i) => (all || i === j || i === j2 ? q + gauss() * sigma * (hi[i] - lo[i]) * 0.5 : q));
        const cy = run(decode(y), 0.09);
        if (cy < c) { x = y; c = cy; sigma = Math.min(0.4, sigma * 1.35); } else sigma = Math.max(0.0006, sigma * 0.965);
        if (sigma < 0.00065 && k > 300) break;
      }
      if (c < tplBest.c) tplBest = { x, c };
      if (tplBest.c < 0.75) break;
    }
    if (tplBest.c < best.cost - 0.15) best = { moves: decode(tplBest.x), cost: tplBest.c };
    if (best.cost < 1.2) break;
  }
  best.moves = best.moves.filter((m) => Math.abs(m.d) >= 0.03).map((m) => ({ w: m.w, d: Math.round(m.d * 1000) / 1000 }));
  return best;
}

const out: Record<string, Record<string, [number, number][]>> = {};
const only = process.argv[2];
let failed = 0;
for (const def of LEVELS) {
  if (only && def.id !== only) continue;
  out[def.id] = {};
  for (const spec of Object.values(SPECS)) {
    const t0 = Date.now();
    const { moves, cost } = solve(def, spec);
    let pose = buildScene(def).spawn;
    for (const m of moves) pose = advance(spec, pose, m.w * maxSteer(spec), m.d);
    const rep = inspect(spec, pose, buildScene(def).slot!);
    if (!rep.inside) failed++;
    out[def.id][spec.id] = moves.map((m) => [m.w, m.d]);
    const k = buildScene(def).slot!.kind === 'parallel' || def.id.endsWith('arriere');
    console.log(def.id.padEnd(18), spec.id, 'coût', cost.toFixed(2), rep.inside ? 'OK ' : 'NON', `${countMoves(moves, k)} coups`, `angle ${rep.angle.toFixed(1)}`, `trottoir ${rep.kerbFront.toFixed(2)}/${rep.kerbRear.toFixed(2)}`, moves.map((m) => `${m.w}:${m.d.toFixed(2)}`).join(' '), `${Date.now() - t0}ms`);
  }
}
if (!only) writeFileSync(new URL('../src/game/demos.json', import.meta.url), JSON.stringify(out, null, 1));
if (failed) { console.error(`${failed} manœuvre(s) sans solution`); process.exitCode = 1; }
