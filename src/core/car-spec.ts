import { type Poly } from './geometry.ts';

/**
 * Cotes de la Toyota Yaris 3 hybride.
 * Source : fiche technique presse Toyota UK de janvier 2017 (Yaris 3 restylée)
 * https://media.toyota.co.uk/wp-content/uploads/sites/5/1485445765170110MTechSpec.pdf
 *
 * Contrôle de cohérence : avec 9,6 m de diamètre de braquage, l'angle moyen des roues
 * avant à fond vaut 36,8°. 2,65 tours de butée à butée font 477° de chaque côté,
 * soit une démultiplication de 477 / 36,8 = 13,0 : exactement le 13.0:1 annoncé.
 */
export interface CarSpec {
  id: string;
  label: string;
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  frontTrack: number;
  rearTrack: number;
  frontOverhang: number;
  rearOverhang: number;
  /** Diamètre de braquage entre trottoirs (roue avant extérieure), en mètres. */
  turningCircle: number;
  /** Tours de volant de butée à butée. */
  lockToLock: number;
  tyreWidth: number;
  tyreRadius: number;
}

const common = {
  length: 3.95, width: 1.695, height: 1.51, wheelbase: 2.51,
  frontOverhang: 0.81, rearOverhang: 0.63,
};

export const YARIS_15: CarSpec = {
  ...common, id: '15', label: 'Pneus 175/65 R15',
  frontTrack: 1.47, rearTrack: 1.46, turningCircle: 9.6, lockToLock: 2.65,
  tyreWidth: 0.175, tyreRadius: 0.304,
};
export const YARIS_16: CarSpec = {
  ...common, id: '16', label: 'Pneus 195/50 R16',
  frontTrack: 1.46, rearTrack: 1.445, turningCircle: 10.0, lockToLock: 2.98,
  tyreWidth: 0.195, tyreRadius: 0.301,
};
export const SPECS: Record<string, CarSpec> = { '15': YARIS_15, '16': YARIS_16 };

/** Rayon décrit par le milieu de l'essieu arrière, volant à fond. */
export function minRearRadius(s: CarSpec): number {
  const outer = s.turningCircle / 2;
  return Math.sqrt(outer * outer - s.wheelbase * s.wheelbase) - s.frontTrack / 2;
}
/** Angle de braquage moyen des roues avant, volant à fond (radians). */
export const maxSteer = (s: CarSpec): number => Math.atan(s.wheelbase / minRearRadius(s));
/** Angle maxi du volant de chaque côté (degrés). */
export const maxWheelDeg = (s: CarSpec): number => (s.lockToLock * 360) / 2;

/**
 * Contour de la carrosserie vu de dessus, repère de l'essieu arrière (x vers l'avant, z à droite).
 * Les angles sont arrondis comme sur la vraie : le cercle de braquage hors tout retombe
 * alors sur les 10,2 m annoncés par Toyota.
 */
export function bodyOutline(s: CarSpec): Poly {
  return roundedOutline(-s.rearOverhang, s.wheelbase + s.frontOverhang, s.width / 2, 0.6, 0.45, 0.35, 0.3);
}

export function roundedOutline(
  back: number, front: number, hw: number, fx: number, fz: number, rx: number, rz: number, steps = 4,
): Poly {
  const out: Poly = [];
  const corner = (cx: number, cz: number, ax: number, az: number, a0: number) => {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (i / steps) * (Math.PI / 2);
      out.push({ x: cx + ax * Math.cos(a), z: cz + az * Math.sin(a) });
    }
  };
  corner(front - fx, hw - fz, fx, fz, 0);
  corner(back + rx, hw - rz, rx, rz, Math.PI / 2);
  corner(back + rx, -hw + rz, rx, rz, Math.PI);
  corner(front - fx, -hw + fz, fx, fz, (3 * Math.PI) / 2);
  return out;
}

/** Longueur mini de place pour rentrer en un seul mouvement de recul (sans marge). */
export function oneShotGap(s: CarSpec, frontCarWidth = s.width): number {
  const R = minRearRadius(s);
  const outline = bodyOutline(s);
  const inner = R + s.width / 2 - frontCarWidth; // côté rue de la voiture de devant
  let best = 0;
  for (const p of outline) {
    const r2 = p.x * p.x + (p.z + R) * (p.z + R);
    if (p.x > 0 && r2 > inner * inner) best = Math.max(best, Math.sqrt(r2 - inner * inner));
  }
  return best + s.rearOverhang;
}

/** Gabarits des voitures garées. */
export interface ParkedKind { id: string; length: number; width: number; height: number }
export const PARKED: Record<string, ParkedKind> = {
  mini: { id: 'mini', length: 3.6, width: 1.62, height: 1.5 },
  citadine: { id: 'citadine', length: 4.05, width: 1.74, height: 1.47 },
  break: { id: 'break', length: 4.55, width: 1.8, height: 1.5 },
  van: { id: 'van', length: 4.95, width: 1.92, height: 1.95 },
};
export type ParkedId = keyof typeof PARKED;
