import { cityLayout, type Region } from '../city/layout.ts';
import { CATHEDRAL, ROUNDABOUT, WORLD } from '../city/plan.ts';
import { dist, pointSegDist, rectPoly, wrap, type Poly, type V2 } from '../core/geometry.ts';
import type { Pose } from '../core/vehicle.ts';
import { C } from './palette.ts';

const FONT = '"Fredoka Variable", sans-serif';
/** Pixels par mètre, hauteur du bandeau, position de la voiture dans la hauteur. */
const SCALE = 4.6, BAR = 48, CAR_Y = 0.6, LAND = '#dcedc2';

let plan: HTMLCanvasElement | null = null;
/** Le plan de la ville, dessiné une seule fois : ensuite on le déplace et on le tourne, ce qui ne coûte presque rien. */
function cityPlan(): HTMLCanvasElement {
  if (plan) return plan;
  const L = cityLayout();
  plan = document.createElement('canvas'); plan.width = Math.ceil((WORLD.maxX - WORLD.minX) * SCALE); plan.height = Math.ceil((WORLD.maxZ - WORLD.minZ) * SCALE);
  const g = plan.getContext('2d')!;
  g.fillStyle = LAND; g.fillRect(0, 0, plan.width, plan.height); g.scale(SCALE, SCALE); g.translate(-WORLD.minX, -WORLD.minZ); g.lineJoin = 'round';
  const trace = (rings: Poly[]) => { g.beginPath(); for (const r of rings) { r.forEach((q, i) => (i ? g.lineTo(q.x, q.z) : g.moveTo(q.x, q.z))); g.closePath(); } };
  const area = (regions: Region[], color: string) => { trace(regions.flatMap((r) => [r.outer, ...r.holes])); g.fillStyle = color; g.fill('evenodd'); };
  area(L.pavement, '#efe9f6'); area(L.paved, '#f6e3cf'); area(L.grass, '#cde8a8'); area(L.river, '#7cc8ea');
  g.fillStyle = '#d2cae6'; for (const h of L.houses) { trace([rectPoly(h.c, h.theta, h.d, h.w)]); g.fill(); }
  g.fillStyle = '#b9a8e0'; trace([rectPoly(CATHEDRAL.c, CATHEDRAL.theta, CATHEDRAL.length, CATHEDRAL.width)]); g.fill();
  trace(L.roadRegions.flatMap((r) => [r.outer, ...r.holes])); g.strokeStyle = '#a99fd0'; g.lineWidth = 0.9; g.stroke(); g.fillStyle = '#ffffff'; g.fill('evenodd');
  return plan;
}
/** Rue où se trouve la voiture. */
function street(p: V2): string {
  let name = ROUNDABOUT.name, best = Math.abs(dist(p, ROUNDABOUT.c) - ROUNDABOUT.r) - ROUNDABOUT.hw;
  for (const { road, line } of cityLayout().roadLines) for (let i = 0; i < line.length - (road.closed ? 0 : 1); i++) {
    const d = pointSegDist(p, line[i], line[(i + 1) % line.length]) - road.hw;
    if (d < best) { best = d; name = road.name; }
  }
  return name;
}

/** GPS de bord : la vraie ville, tournée dans le sens de la marche. Redessiné seulement quand la voiture bouge. */
export class Gps {
  private at: Pose | null = null;
  private goal: V2 | null = null;
  private last = 0;
  private readonly g: CanvasRenderingContext2D;
  constructor(g: CanvasRenderingContext2D) { this.g = g; }

  /** Renvoie vrai si l'image a changé. */
  update(p: Pose, goal: V2 | null): boolean {
    const a = this.at, now = performance.now();
    if (a && goal === this.goal && ((dist(a, p) < 0.1 && Math.abs(wrap(a.theta - p.theta)) < 0.01) || now - this.last < 66)) return false;
    this.at = { ...p }; this.goal = goal; this.last = now;
    this.draw(p, goal);
    return true;
  }

  private draw(p: Pose, goal: V2 | null): void {
    const g = this.g, W = g.canvas.width, H = g.canvas.height, cx = W / 2, cy = BAR + (H - BAR) * CAR_Y, turn = -Math.PI / 2 - p.theta, map = cityPlan();
    g.fillStyle = LAND; g.fillRect(0, 0, W, H); g.lineJoin = g.lineCap = 'round';
    g.save(); g.translate(cx, cy); g.rotate(turn); g.drawImage(map, (WORLD.minX - p.x) * SCALE, (WORLD.minZ - p.z) * SCALE); g.restore();

    if (goal) {
      // Place à prendre : au bord de l'écran si elle est plus loin.
      const dx = (goal.x - p.x) * SCALE, dz = (goal.z - p.z) * SCALE, x = dx * Math.cos(turn) - dz * Math.sin(turn), y = dx * Math.sin(turn) + dz * Math.cos(turn), m = 26;
      const k = Math.min(1, (cx - m) / Math.max(1e-6, Math.abs(x)), (y < 0 ? cy - BAR - m : H - m - cy) / Math.max(1e-6, Math.abs(y)));
      g.fillStyle = C.orange; g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.arc(cx + x * k, cy + y * k, 19, 0, 7); g.stroke(); g.fill();
      g.fillStyle = '#fff'; g.font = `600 27px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', cx + x * k, cy + y * k + 1);
    }
    g.fillStyle = '#4a44d4'; g.strokeStyle = '#fff'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(cx, cy - 21); g.lineTo(cx + 15, cy + 15); g.lineTo(cx, cy + 7); g.lineTo(cx - 15, cy + 15); g.closePath(); g.stroke(); g.fill();

    g.fillStyle = C.ink; g.fillRect(0, 0, W, BAR); g.fillStyle = '#fff'; g.font = `600 27px ${FONT}`; g.textBaseline = 'middle';
    const far = goal ? `${Math.round(dist(goal, p))} m` : '';
    g.textAlign = 'right'; g.fillText(far, W - 18, BAR / 2 + 1);
    g.textAlign = 'left'; g.fillText(street(p), 18, BAR / 2 + 1, W - 36 - (far ? g.measureText(far).width + 16 : 0));
  }
}
