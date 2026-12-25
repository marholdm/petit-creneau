import { v, type V2 } from '../core/geometry.ts';

/**
 * Plan de la mini-Mende, en mètres (x vers l'est, z vers le sud).
 * Tracé simplifié d'après le vrai plan : le boulevard circulaire autour du vieux centre,
 * le Lot au nord-ouest avec ses quais, le rond-point à l'ouest.
 */
export interface Node extends V2 { r?: number }
export interface Road {
  id: string;
  name: string;
  nodes: Node[];
  closed?: boolean;
  /** Demi-largeur de chaussée, hors stationnement. */
  hw: number;
  /** Rue étroite du vieux centre : pavés et potelets. */
  old?: boolean;
  /** Pas de marquage central. */
  noLine?: boolean;
}
const n = (x: number, z: number, r = 14): Node => ({ x, z, r });

export const ROADS: Road[] = [
  {
    id: 'ring', name: 'Boulevard', closed: true, hw: 3.25,
    nodes: [n(72, -2, 10), n(44, -42), n(-6, -66), n(-54, -68, 10), n(-64, -28), n(-58, 10), n(-42, 46), n(-12, 68), n(26, 58), n(60, 22)],
  },
  { id: 'avenue', name: 'Avenue Foch', hw: 3.25, nodes: [n(-58, 10), n(-110, 2), n(-156, 0.4)] },
  { id: 'quai', name: 'Quai de la Petite Roubeyrolle', hw: 3.25, nodes: [n(-168, -8.5), n(-176, -34), n(-150, -62), n(-88, -98, 10), n(-66, -92, 10), n(-54, -68)] },
  { id: 'grande', name: 'Quai de la Grande Roubeyrolle', hw: 3, nodes: [n(-88, -98), n(-105, -128, 8), n(-168, -92), n(-217, -46), n(-221, 5, 8), n(-174, 1)] },
  { id: 'doumer', name: 'Allée Paul Doumer', hw: 3, nodes: [n(-54, -68), n(-30, -100), n(40, -112), n(100, -96), n(108, -50), n(72, -2)] },
  { id: 'aigues', name: "Rue d'Aigues Passes", hw: 1.95, old: true, noLine: true, nodes: [n(-58, 10), n(-20, 6)] },
  { id: 'droite', name: 'Rue Droite', hw: 1.95, old: true, noLine: true, nodes: [n(-20, 6), n(24, 2), n(72, -2)] },
  { id: 'notredame', name: 'Rue Notre-Dame', hw: 1.95, old: true, noLine: true, nodes: [n(-36, -67.3), n(-26, -34), n(-20, 6)] },
  { id: 'arjal', name: "Rue de l'Arjal", hw: 1.95, old: true, noLine: true, nodes: [n(24, 2), n(21, 32), n(12, 61.7)] },
  { id: 'jaures', name: 'Parking Jean Jaurès', hw: 3, noLine: true, nodes: [n(-112, 2, 3), n(-112, 22, 3), n(-151, 22, 3), n(-151, 0.6, 3)] },
];

export const ROUNDABOUT = { c: v(-165, 0), r: 9, hw: 3.6, name: 'Rond-point' };

export const RIVER: { nodes: V2[]; width: number } = {
  width: 16,
  nodes: [v(-250, 150), v(-226, 62), v(-203, 6), v(-199, -42), v(-158, -76), v(-96, -112), v(-60, -134), v(0, -146), v(60, -146), v(190, -128)],
};

export type StripKind = 'parallel' | 'epi' | 'epi-arriere' | 'bataille';
export interface Strip {
  id: string;
  road: string;
  /** Tronçon entre nodes[seg] et nodes[seg + 1]. */
  seg: number;
  /** Côté de stationnement, dans le sens nodes[seg] vers nodes[seg + 1]. */
  side: 1 | -1;
  /** Début et fin le long du tronçon, en mètres. */
  from: number;
  to: number;
  kind: StripKind;
  /** Sens de marche de la voie qui dessert les places : +1 dans le sens du tronçon. */
  flow: 1 | -1;
  /** Densité de voitures garées en balade. */
  fill?: number;
}

/** Profondeurs et largeurs usuelles (norme NF P91-100) : 5 × 2,30 m en bataille, 2,20 m à 45°. */
export const BAY = { parallelDepth: 2.0, batailleDepth: 5.0, batailleWidth: 2.4, epiDepth: 4.8, epiWidth: 2.3, epiAngle: 45 };

export const STRIPS: Strip[] = [
  { id: 'quai-ville', road: 'quai', seg: 2, side: 1, from: 9, to: 62, kind: 'parallel', flow: 1 },
  { id: 'soubeyran-ext', road: 'ring', seg: 8, side: 1, from: 8, to: 42, kind: 'parallel', flow: 1 },
  { id: 'soubeyran-int', road: 'ring', seg: 8, side: -1, from: 8, to: 40, kind: 'parallel', flow: -1 },
  { id: 'roussel-int', road: 'ring', seg: 3, side: -1, from: 8, to: 34, kind: 'parallel', flow: 1 },
  { id: 'roussel-sud', road: 'ring', seg: 5, side: 1, from: 9, to: 32, kind: 'parallel', flow: 1 },
  { id: 'arnault-epi', road: 'ring', seg: 0, side: 1, from: 9, to: 40, kind: 'epi-arriere', flow: 1 },
  { id: 'arnault-ouest', road: 'ring', seg: 1, side: 1, from: 9, to: 44, kind: 'parallel', flow: 1 },
  { id: 'avenue-sud', road: 'avenue', seg: 0, side: -1, from: 10, to: 44, kind: 'parallel', flow: -1 },
  { id: 'avenue-nord', road: 'avenue', seg: 0, side: 1, from: 10, to: 44, kind: 'parallel', flow: 1 },
  { id: 'aigues-sud', road: 'aigues', seg: 0, side: 1, from: 8, to: 33, kind: 'parallel', flow: 1 },
  { id: 'droite-nord', road: 'droite', seg: 0, side: -1, from: 7, to: 38, kind: 'parallel', flow: 1 },
  { id: 'jaures-epi', road: 'jaures', seg: 1, side: 1, from: 4.5, to: 34.5, kind: 'epi', flow: 1 },
  { id: 'jaures-bataille', road: 'jaures', seg: 1, side: -1, from: 3, to: 36, kind: 'bataille', flow: 1 },
  { id: 'doumer-sud', road: 'doumer', seg: 1, side: 1, from: 12, to: 58, kind: 'parallel', flow: 1 },
];

/** Monuments et zones réservées, sans maisons générées dessus. */
export const CATHEDRAL = { c: v(1, 27), theta: 0, length: 26, width: 13 };
export const SQUARE = { minX: -33, maxX: -13, minZ: 11.5, maxZ: 42 }; // place Urbain V
export const PARK = { minX: -199, maxX: -176, minZ: -26, maxZ: 40 }; // jardin au bord du Lot

export const WORLD = { minX: -262, maxX: 150, minZ: -170, maxZ: 120 };
