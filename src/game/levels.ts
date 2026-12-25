import { bounds, dirOf, mul, add, angleOf, v, wrap, type V2 } from '../core/geometry.ts';
import { PARKED, type ParkedId } from '../core/car-spec.ts';
import type { Pose } from '../core/vehicle.ts';
import { baySlots, obstacle, onStrip, parallelSlot, parkedPoly, stripFrame, type Obstacle, type ParkedCar, type Slot } from '../city/layout.ts';
import { rng } from '../core/geometry.ts';
import { STRIPS } from '../city/plan.ts';

export interface LevelDef {
  id: string;
  title: string;
  place: string;
  group: 'creneau' | 'autres';
  strip: string;
  /** Créneau : centre de la place le long du tronçon et longueur libre (m). */
  s?: number;
  gap?: number;
  front?: ParkedId;
  rear?: ParkedId;
  /** Épi et bataille : numéro de la place. */
  bay?: number;
  /** Nez vers le fond (true) ou vers la sortie (false). */
  noseIn?: boolean;
  /** Sens d'arrivée, si différent du sens normal de la bande. */
  arrive?: 1 | -1;
  /** Position latérale au départ, depuis l'axe de la rue vers les places. */
  lane?: number;
  back?: number;
  hint: string;
}

export const LEVELS: LevelDef[] = [
  { id: 'quai-large', title: 'La place de luxe', place: 'Quai de la Petite Roubeyrolle', group: 'creneau', strip: 'quai-ville', s: 34, gap: 7.4, front: 'citadine', rear: 'mini', hint: "7,40 m rien que pour toi. Parfait pour prendre le coup." },
  { id: 'quai-normal', title: 'Créneau tranquille', place: 'Quai de la Petite Roubeyrolle', group: 'creneau', strip: 'quai-ville', s: 40, gap: 6.4, front: 'break', rear: 'citadine', hint: "6,40 m : la taille d'une place confortable en ville." },
  { id: 'soubeyran', title: 'Le vrai créneau', place: 'Boulevard du Soubeyran', group: 'creneau', strip: 'soubeyran-ext', s: 24, gap: 5.9, front: 'citadine', rear: 'break', hint: '5,90 m. Il faut braquer franchement et au bon moment.' },
  { id: 'roussel-gauche', title: 'Créneau à gauche', place: 'Boulevard Théophile Roussel', group: 'creneau', strip: 'roussel-int', s: 20, gap: 6.2, front: 'citadine', rear: 'mini', hint: 'Sens unique, place à gauche : tout est inversé.' },
  { id: 'aigues', title: 'Rue étroite', place: "Rue d'Aigues Passes", group: 'creneau', strip: 'aigues-sud', s: 21, gap: 6.1, front: 'mini', rear: 'citadine', hint: "Moins de 4 m de large et des potelets en face : surveille ton nez quand il balaie." },
  { id: 'avenue-van', title: 'Derrière la camionnette', place: 'Avenue Foch', group: 'creneau', strip: 'avenue-nord', s: 26, gap: 5.6, front: 'van', rear: 'citadine', hint: '5,60 m derrière un gros gabarit. Ça passe en un seul recul, si tu pars du bon endroit.' },
  { id: 'droite', title: 'Étroite, et à gauche', place: 'Rue Droite', group: 'creneau', strip: 'droite-nord', s: 22, gap: 5.8, front: 'citadine', rear: 'mini', hint: 'Le vieux Mende, côté gauche. Prends ton temps.' },
  { id: 'soubeyran-serre', title: 'Au chausse-pied', place: 'Boulevard du Soubeyran', group: 'creneau', strip: 'soubeyran-int', s: 23, gap: 5.0, front: 'break', rear: 'citadine', hint: "5 m tout rond : trop court pour rentrer en un seul recul, même sur le papier. Il faut faire des allers-retours." },
  { id: 'marche', title: 'Samedi, jour de marché', place: 'Boulevard Théophile Roussel', group: 'creneau', strip: 'roussel-sud', s: 20, gap: 4.85, front: 'van', rear: 'van', hint: "90 cm de rab en tout. C'est la seule place de Mende, courage." },
  { id: 'epi-avant', title: 'Épi, en avant', place: 'Parking Jean Jaurès', group: 'autres', strip: 'jaures-epi', bay: 4, noseIn: true, lane: -1.3, back: 10, hint: 'Écarte-toi un peu des voitures avant de braquer.' },
  { id: 'epi-arriere', title: 'Épi, en reculant', place: 'Boulevard Lucien Arnault', group: 'autres', strip: 'arnault-epi', bay: 3, noseIn: true, lane: 1.2, back: 7, hint: "Dépasse la place, puis recule dedans. Tu repartiras avec une vue dégagée." },
  { id: 'bataille-arriere', title: 'Bataille, en reculant', place: 'Parking Jean Jaurès', group: 'autres', strip: 'jaures-bataille', bay: 7, noseIn: false, arrive: -1, lane: 0.2, back: 7, hint: "La marche arrière est plus facile qu'en avant : ce sont les roues arrière qui guident." },
  { id: 'bataille-avant', title: 'Bataille, en avant', place: 'Parking Jean Jaurès', group: 'autres', strip: 'jaures-bataille', bay: 5, noseIn: true, arrive: -1, lane: -1.7, back: 11, hint: "L'allée fait 6 m. Serre bien à l'opposé avant de tourner." },
];

export interface Scene {
  slot: Slot | null;
  noseIn: boolean;
  spawn: Pose;
  parked: ParkedCar[];
  obstacles: Obstacle[];
  /** Direction regardée au départ (cap de la rue) et côté de la place, pour placer la caméra. */
  heading: number;
  side: 1 | -1;
}

export const PARKED_COLORS = 8;
const KINDS: ParkedId[] = ['mini', 'citadine', 'citadine', 'break', 'van'];
export const parkedObstacle = (c: ParkedCar): Obstacle => { const p = parkedPoly(c); return { ...obstacle(p, 'voiture'), box: bounds(p) }; };

/** Voiture garée le long du trottoir, centrée en s. */
function along(strip: string, s: number, kind: ParkedId, rand: () => number, tidy = false): ParkedCar {
  const f = stripFrame(strip), k = PARKED[kind];
  const kerb = tidy ? 0.2 : 0.16 + rand() * 0.14;
  return {
    kind, c: onStrip(f, s, f.kerb - kerb - k.width / 2),
    theta: angleOf(mul(f.d, f.strip.flow)) + (tidy ? 0 : (rand() - 0.5) * 0.02), color: Math.floor(rand() * PARKED_COLORS),
  };
}

export function buildScene(def: LevelDef): Scene {
  const f = stripFrame(def.strip);
  const rand = rng([...def.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0);
  const parked: ParkedCar[] = [];
  let slot: Slot;
  let spawn: Pose;
  const flow = def.arrive ?? f.strip.flow;
  const heading = angleOf(mul(f.d, flow));

  if (f.strip.kind === 'parallel') {
    const s = def.s!, gap = def.gap!;
    slot = parallelSlot(f, s, gap, def.id);
    for (const [sign, first] of [[flow, def.front!], [-flow, def.rear!]] as const) {
      let edge = s + (sign * gap) / 2;
      let kind: ParkedId = first;
      let tidy = true;
      for (;;) {
        const L = PARKED[kind].length;
        const c = edge + (sign * L) / 2;
        if (c + L / 2 > f.strip.to - 0.2 || c - L / 2 < f.strip.from + 0.2) break;
        if (tidy || rand() < 0.85) parked.push(along(def.strip, c, kind, rand, tidy));
        edge += sign * (L + 0.7 + rand() * 0.8);
        kind = KINDS[Math.floor(rand() * KINDS.length)];
        tidy = false;
      }
    }
    // Au départ : dans la rue, un peu avant la place, à 70 cm des voitures garées.
    const rearLen = PARKED[def.rear!].length;
    const lane = def.lane ?? f.kerb - (0.2 + PARKED[def.front!].width + 0.7 + 0.8475);
    const at = onStrip(f, s - flow * (gap / 2 + rearLen + (def.back ?? 0)), lane);
    spawn = { x: at.x, z: at.z, theta: heading };
  } else {
    const bays = baySlots(f);
    slot = { ...bays[def.bay!], id: def.id };
    bays.forEach((b, i) => {
      if (i === def.bay) return;
      if (Math.abs(i - def.bay!) > 1 && rand() < 0.25) return;
      const kind: ParkedId = Math.abs(i - def.bay!) === 1 ? (rand() < 0.5 ? 'citadine' : 'break') : KINDS[Math.floor(rand() * KINDS.length)];
      parked.push(inBay(b, kind, rand));
    });
    const mid = add(v(0, 0), slot.c);
    const s = (mid.x - f.o.x) * f.d.x + (mid.z - f.o.z) * f.d.z;
    const at = onStrip(f, s - flow * def.back!, def.lane ?? 0);
    spawn = { x: at.x, z: at.z, theta: heading };
  }
  return { slot, noseIn: def.noseIn ?? true, spawn, parked, obstacles: parked.map(parkedObstacle), heading, side: (f.strip.side * flow) as 1 | -1 };
}

function inBay(b: Slot, kind: ParkedId, rand: () => number): ParkedCar {
  const k = PARKED[kind];
  const flip = b.kind === 'bataille' && rand() < 0.4;
  const push = b.kind === 'bataille' ? (b.length - k.length) / 2 - 0.25 : -0.05;
  const axis = dirOf(b.theta);
  const c: V2 = add(b.c, mul(axis, b.kind === 'epi-arriere' ? 0 : push));
  return { kind, c, theta: wrap(b.theta + (flip ? Math.PI : 0) + (rand() - 0.5) * 0.03), color: Math.floor(rand() * PARKED_COLORS) };
}

/** Balade libre : toutes les bandes sont garnies, avec des trous de tailles variées. */
export function buildFree(seed: number, skip: (id: string, road: string) => boolean = () => false): { parked: ParkedCar[]; obstacles: Obstacle[]; slots: Slot[] } {
  const rand = rng(seed);
  const parked: ParkedCar[] = [];
  const slots: Slot[] = [];
  for (const strip of STRIPS) {
    if (skip(strip.id, strip.road)) continue;
    const f = stripFrame(strip.id);
    if (strip.kind === 'parallel') {
      let e = strip.from + 0.3;
      let sinceGap = 0;
      while (e < strip.to - 4) {
        const wantGap = (sinceGap >= 2 && rand() < 0.5) || (sinceGap === 0 && slots.every((q) => q.strip !== strip) && rand() < 0.3);
        if (wantGap) {
          const gap = 5.3 + rand() * 2;
          if (e + gap > strip.to) break;
          slots.push(parallelSlot(f, e + gap / 2, gap, `${strip.id}-${e.toFixed(1)}`));
          e += gap; sinceGap = 0;
        } else {
          const kind = KINDS[Math.floor(rand() * KINDS.length)], L = PARKED[kind].length;
          if (e + L > strip.to - 0.2) break;
          parked.push(along(strip.id, e + L / 2, kind, rand));
          e += L; sinceGap++;
          e += 0.6 + rand() * 0.5;
        }
      }
    } else {
      baySlots(f).forEach((b) => { if (rand() < 0.68) parked.push(inBay(b, KINDS[Math.floor(rand() * KINDS.length)], rand)); else slots.push(b); });
    }
  }
  return { parked, obstacles: parked.map(parkedObstacle), slots };
}
