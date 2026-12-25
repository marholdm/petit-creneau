import { angleOf, deg, rad, toLocal, toWorld, wrap, type V2 } from '../core/geometry.ts';
import { bodyOutline, maxSteer, minRearRadius, type CarSpec } from '../core/car-spec.ts';
import { advance, type Gear, type Pose } from '../core/vehicle.ts';
import { circleObstacle, onStrip, stripFrame, type Slot } from '../city/layout.ts';
import { buildScene, type LevelDef, type Scene } from './levels.ts';

/** Ce que la monitrice voit à chaque instant. */
export interface LessonCtx {
  spec: CarSpec;
  /** Pose anticipée : là où la voiture s'arrêtera si on freine maintenant. */
  pose: Pose;
  start: Pose;
  /** −1 à fond à gauche, +1 à fond à droite. */
  wheel: number;
  gear: Gear;
  slot: Slot | null;
  side: 1 | -1;
}
export type Step =
  | { do: 'wheel'; w: -1 | 0 | 1; say: string; real?: string }
  | { do: 'gear'; gear: Gear; say: string; real?: string }
  | { do: 'move'; gear: 'D' | 'R'; w: -1 | 0 | 1; say: string; real?: string; until: (c: LessonCtx) => boolean; mark?: (c: LessonCtx) => V2 | null; optional?: boolean }
  | { do: 'read'; say: string; real?: string }
  | { do: 'park'; say: string; real?: string };

export interface Lesson {
  id: string;
  title: string;
  sub: string;
  scene: (spec: CarSpec) => Scene;
  steps: (spec: CarSpec) => Step[];
  pivot?: boolean;
}

const turnedBy = (c: LessonCtx, degrees: number): boolean => Math.abs(deg(wrap(c.pose.theta - c.start.theta))) >= degrees;
const rear = (p: Pose, spec: CarSpec): V2 => toWorld(p, p.theta, -spec.rearOverhang, 0);
const dec = (x: number, n = 1): string => x.toFixed(n).replace('.', ',');
const G = (w: number): string => (w > 0 ? 'droite' : 'gauche');

/** Parking Jean Jaurès vidé, pour manœuvrer au large. */
function openLot(at: number, q: number, cones: V2[] = []): Scene {
  const f = stripFrame('jaures-bataille'), p = onStrip(f, at, q);
  const heading = angleOf(f.d);
  return { slot: null, noseIn: true, spawn: { x: p.x, z: p.z, theta: heading }, parked: [], obstacles: cones.map((c) => circleObstacle(c, 0.18, 'cône')), heading, side: -1 };
}

/** Longueur dont le nez déborde sur le côté extérieur quand on braque à fond en reculant. */
export function noseSwing(spec: CarSpec): number {
  const R = minRearRadius(spec);
  return Math.max(...bodyOutline(spec).map((p) => Math.hypot(p.x, p.z + R))) - R - spec.width / 2;
}

function reversing(w: 1 | -1): Lesson {
  const s = G(w), o = G(-w);
  return {
    id: w > 0 ? 'recul-droite' : 'recul-gauche', title: `Reculer, volant à ${s}`, sub: "Comprendre où part l'arrière, et où part le nez", pivot: true,
    scene: () => openLot(15, w > 0 ? 2.6 : -1.2),
    steps: () => [
      { do: 'wheel', w, say: `À l'arrêt, tourne le volant à fond à ${s}.` },
      { do: 'move', gear: 'R', w, until: (c) => turnedBy(c, 55), say: "Recule doucement et regarde les traces : bleu pour les roues arrière, orange pour l'avant.", real: `En marche arrière, l'arrière va du côté où tu tournes le volant.` },
      { do: 'read', say: `L'arrière est parti à ${s}, et le nez a pivoté vers la ${o}. La voiture tourne autour du point rose, toujours aligné avec les roues arrière.` },
      { do: 'move', gear: 'D', w, until: (c) => turnedBy(c, 54), say: 'Ne touche pas au volant, et repars en avant.', real: 'Si un créneau part mal, ressors sans bouger le volant : tu reprends exactement le même chemin.' },
      { do: 'read', say: 'Te revoilà pile au départ. Même volant, même chemin, dans un sens comme dans l\'autre.' },
    ],
  };
}

function creneauSteps(def: LevelDef): (spec: CarSpec) => Step[] {
  return (spec) => {
    const scene = buildScene(def), s = scene.side, a = G(s), b = G(-s);
    const R = minRearRadius(spec), slot = scene.slot!;
    const frontEdge = slot.length / 2; // pare-chocs arrière de la voiture de devant
    const along = (p: V2) => toLocal(slot.c, slot.theta, p).x;
    /** Distance latérale entre le milieu de l'essieu arrière et la bordure. */
    const toKerb = (p: V2) => slot.width / 2 - s * toLocal(slot.c, slot.theta, p).z;
    const goal = 0.21 + spec.rearTrack / 2 + spec.tyreWidth / 2;
    const theta = (p: Pose) => Math.abs(wrap(p.theta - slot.theta));
    return [
      { do: 'move', gear: 'D', w: 0, until: (c) => along(rear(c.pose, spec)) >= frontEdge - 0.03, mark: () => toWorld(slot.c, slot.theta, frontEdge, -s * (slot.width / 2 + 0.9)), say: 'Avance tout droit, à côté de la voiture de devant. On veut les deux pare-chocs arrière alignés.', real: 'Garde 50 à 80 cm entre les deux voitures : plus près, tu risques de la toucher ; plus loin, il faut plus de place.' },
      { do: 'wheel', w: s, say: `Stop. À l'arrêt, volant à fond à ${a}, vers le trottoir.` },
      { do: 'move', gear: 'R', w: s, until: (c) => theta(c.pose) >= rad(45), say: "Recule doucement jusqu'à être à 45°.", real: `Dans ton rétro ${b === 'droite' ? 'droit' : b}, la voiture de derrière apparaît petit à petit. Quand tu vois ses deux phares, continue encore un tout petit peu : tu es à 45°. Et surveille ton nez, il balaie côté rue.` },
      { do: 'wheel', w: 0, say: 'Stop. Remets le volant droit.' },
      { do: 'move', gear: 'R', w: 0, until: (c) => toKerb(c.pose) - R * (1 - Math.cos(theta(c.pose))) <= goal + 0.01, say: "Recule tout droit, encore un petit peu.", real: `C'est bon quand ton rétro ${a === 'droite' ? 'droit' : a} vient de dépasser le pare-chocs arrière de la voiture de devant.` },
      { do: 'wheel', w: -s as 1 | -1, say: `Stop. Volant à fond à ${b}, vers la rue.` },
      { do: 'move', gear: 'R', w: -s as 1 | -1, until: (c) => s * wrap(c.pose.theta - slot.theta) >= -rad(0.4), say: 'Recule : le nez rentre dans la place tout seul.', real: "Arrête-toi dès que tu es parallèle au trottoir. Si tu sens la roue arrière toucher, c'est que tu as contre-braqué trop tard." },
      { do: 'wheel', w: 0, say: 'Redresse le volant.', real: 'Roues droites, tu repartiras plus facilement.' },
      { do: 'move', gear: 'D', w: 0, optional: true, until: (c) => along(toWorld(c.pose, c.pose.theta, 1.345, 0)) >= -0.06, say: 'Avance un peu, pour te centrer entre les deux voitures.', real: 'Laisse de quoi sortir à tes voisins.' },
      { do: 'park', say: 'Passe le levier sur P.' },
    ];
  };
}

const LEFT: LevelDef = { id: 'lecon-gauche', title: '', place: 'Boulevard Théophile Roussel', group: 'creneau', strip: 'roussel-int', s: 20, gap: 6.6, front: 'citadine', rear: 'mini', hint: '' };
const RIGHT: LevelDef = { id: 'lecon-droite', title: '', place: 'Quai de la Petite Roubeyrolle', group: 'creneau', strip: 'quai-ville', s: 36, gap: 6.6, front: 'citadine', rear: 'citadine', hint: '' };
const BATAILLE: LevelDef = { id: 'lecon-bataille', title: '', place: 'Parking Jean Jaurès', group: 'autres', strip: 'jaures-bataille', bay: 7, noseIn: false, arrive: -1, lane: 0.4, back: 6, hint: '' };
const EPI: LevelDef = { id: 'lecon-epi', title: '', place: 'Parking Jean Jaurès', group: 'autres', strip: 'jaures-epi', bay: 4, noseIn: true, lane: -1.4, back: 10, hint: '' };

/** Vrai quand un quart de tour (ou 45°) lancé maintenant finirait dans l'axe de la place. */
function arcLandsOn(c: LessonCtx, slot: Slot, w: number, ds: number): number {
  const end = advance(c.spec, c.pose, w * maxSteer(c.spec), ds);
  return toLocal(slot.c, slot.theta, end).z;
}

export const LESSONS: Lesson[] = [
  {
    id: 'volant', title: 'Faire connaissance avec le volant', sub: 'Combien de tours, et ce que font les roues', pivot: false,
    scene: () => openLot(14, 0.5),
    steps: (spec) => {
      const t = dec(spec.lockToLock / 2, 1), a = Math.round(deg(maxSteer(spec)));
      return [
        { do: 'wheel', w: 1, say: 'Salut, moi c\'est ta monitrice. Pour commencer, tourne le volant à fond à droite.', real: `Sur ta Yaris, de tout droit à la butée, il y a ${t} tour de volant.` },
        { do: 'wheel', w: -1, say: `Les roues avant, en orange, n'ont pivoté que de ${a}°. Maintenant, à fond à gauche.`, real: `De butée à butée : ${dec(spec.lockToLock, 2)} tours.` },
        { do: 'wheel', w: 0, say: 'Et maintenant, remets les roues droites.', real: `Depuis la butée, reviens d'un tour et un petit tiers. En vrai, avance d'un mètre pour vérifier : si la voiture va droit, c'est bon.` },
        { do: 'read', say: "Un créneau, c'est seulement trois positions de volant : à fond d'un côté, tout droit, à fond de l'autre. Le reste, c'est savoir quand changer." },
      ];
    },
  },
  reversing(1),
  reversing(-1),
  {
    id: 'nez', title: 'Attention au nez', sub: "Quand l'arrière tourne, l'avant déborde de l'autre côté", pivot: false,
    scene: (spec) => {
      const base = openLot(15, 1.6), th = base.spawn.theta;
      const swing = noseSwing(spec) + 0.14;
      // En reculant à droite, le nez part à gauche : une rangée de cônes l'attend de ce côté.
      const cones = Array.from({ length: 8 }, (_, i) => toWorld(base.spawn, th, -1 + i * 0.75, -(spec.width / 2 + swing + 0.18)));
      return { ...base, obstacles: cones.map((c) => circleObstacle(c, 0.18, 'cône')) };
    },
    steps: (spec) => {
      const cm = Math.round(noseSwing(spec) * 100);
      return [
        { do: 'wheel', w: 1, say: 'Tu longes des cônes, sur ta gauche. Volant à fond à droite.' },
        { do: 'move', gear: 'R', w: 1, until: (c) => turnedBy(c, 50), say: 'Recule, et surveille le coin avant gauche. La ligne orange montre où il va passer.' },
        { do: 'read', say: `Ton nez a débordé de ${cm} cm vers la gauche. Dans la rue, c'est là que passent les vélos et les voitures d'en face.`, real: 'Avant de braquer en marche arrière, un coup d\'œil côté rue, puis on y va doucement.' },
      ];
    },
  },
  {
    id: 'le-s', title: 'Le S', sub: 'Un créneau, sans voitures autour', pivot: true,
    scene: () => openLot(9, 0.4),
    steps: (spec) => {
      const shift = 2 * minRearRadius(spec) * (1 - Math.SQRT1_2);
      return [
        { do: 'wheel', w: 1, say: 'Volant à fond à droite.' },
        { do: 'move', gear: 'R', w: 1, until: (c) => turnedBy(c, 45), say: "Recule jusqu'à 45°." },
        { do: 'wheel', w: -1, say: "À l'arrêt, volant à fond à gauche." },
        { do: 'move', gear: 'R', w: -1, until: (c) => turnedBy(c, 44.6), say: "Recule jusqu'à te retrouver parallèle au point de départ." },
        { do: 'wheel', w: 0, say: 'Redresse le volant.' },
        { do: 'read', say: `La voiture s'est décalée de ${dec(shift, 1)} m sur le côté, sans changer de direction. C'est exactement ça, un créneau.`, real: `Une place fait 2 m de large, et tu pars un peu à côté des voitures. Il manque donc quelques dizaines de cm : c'est pour ça qu'on recule un peu tout droit entre les deux.` },
      ];
    },
  },
  { id: 'creneau-droite', title: 'Le créneau à droite', sub: 'Étape par étape, avec les repères à regarder en vrai', scene: () => buildScene(RIGHT), steps: creneauSteps(RIGHT) },
  { id: 'creneau-gauche', title: 'Le créneau à gauche', sub: 'La même chose, en miroir (rue à sens unique)', scene: () => buildScene(LEFT), steps: creneauSteps(LEFT) },
  {
    id: 'bataille', title: 'En bataille, en reculant', sub: "La place perpendiculaire, l'arrière d'abord",
    scene: () => buildScene(BATAILLE),
    steps: (spec) => {
      const scene = buildScene(BATAILLE), slot = scene.slot!, s = scene.side, a = G(s), quarter = (minRearRadius(spec) * Math.PI) / 2;
      const sg0 = Math.sign(arcLandsOn({ spec, pose: scene.spawn } as LessonCtx, slot, s, -quarter));
      return [
        { do: 'move', gear: 'D', w: 0, until: (c) => Math.sign(arcLandsOn(c, slot, s, -quarter)) !== sg0, say: 'Dépasse la place, tout droit.', real: 'Arrête-toi quand ton pare-chocs arrière est au milieu de la place suivante.' },
        { do: 'wheel', w: s, say: `Volant à fond à ${a}, du côté de la place.` },
        { do: 'move', gear: 'R', w: s, until: (c) => turnedBy(c, 89.5), say: "Recule jusqu'à être dans l'axe de la place.", real: 'Regarde dans les deux rétros : tu dois voir les lignes, ou les voitures, de chaque côté.' },
        { do: 'wheel', w: 0, say: 'Redresse le volant.' },
        { do: 'move', gear: 'R', w: 0, until: (c) => toLocal(slot.c, slot.theta, toWorld(c.pose, c.pose.theta, 1.345, 0)).x >= -0.12, say: 'Recule tout droit au fond de la place.' },
        { do: 'park', say: 'Passe le levier sur P.' },
      ];
    },
  },
  {
    id: 'epi', title: 'En épi, en avant', sub: 'La plus simple, si on braque au bon moment',
    scene: () => buildScene(EPI),
    steps: (spec) => {
      const scene = buildScene(EPI), slot = scene.slot!, s = scene.side, a = G(s), arc = (minRearRadius(spec) * Math.PI) / 4;
      const sg0 = Math.sign(arcLandsOn({ spec, pose: scene.spawn } as LessonCtx, slot, s, arc));
      return [
        { do: 'move', gear: 'D', w: 0, until: (c) => Math.sign(arcLandsOn(c, slot, s, arc)) !== sg0, say: "Avance tout droit, en restant bien à l'écart des voitures garées.", real: 'Plus tu es loin des places, plus tu as de marge pour tourner.' },
        { do: 'wheel', w: s, say: `Volant à fond à ${a}.` },
        { do: 'move', gear: 'D', w: s, until: (c) => turnedBy(c, 44.6), say: "Avance jusqu'à être dans l'axe de la place." },
        { do: 'wheel', w: 0, say: 'Redresse le volant.' },
        { do: 'move', gear: 'D', w: 0, until: (c) => toLocal(slot.c, slot.theta, toWorld(c.pose, c.pose.theta, 1.345, 0)).x >= -0.1, say: 'Avance tout droit au fond de la place.' },
        { do: 'park', say: 'Passe le levier sur P.' },
      ];
    },
  },
];
