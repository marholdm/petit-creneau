import { deg, dirOf, dot, overlapDepth, rectPoly, sub, toLocal, toWorld, wrap, type V2 } from './geometry.ts';
import { bodyAt, wheelCentres, type Pose } from './vehicle.ts';
import { bodyOutline, type CarSpec } from './car-spec.ts';
import type { Slot } from '../city/layout.ts';

export interface ParkingReport {
  /** La carrosserie est entièrement dans la place. */
  inside: boolean;
  /** Assez dedans pour proposer de valider. */
  almost: boolean;
  /** Écart d'angle avec la place, en degrés (toujours positif). */
  angle: number;
  /** Créneau : distance pneu-trottoir à l'avant et à l'arrière (m). */
  kerbFront: number;
  kerbRear: number;
  /** Bataille et épi : espace à gauche et à droite jusqu'aux lignes (m). */
  sideLeft: number;
  sideRight: number;
  noseIn: boolean;
}

/** Point du trottoir en face du centre de la place, et direction chaussée vers trottoir (créneau). */
function kerbLine(slot: Slot): { p: V2; n: V2 } {
  const n = dirOf(slot.theta + (slot.kerbSide * Math.PI) / 2);
  return { p: { x: slot.c.x + n.x * (slot.width / 2), z: slot.c.z + n.z * (slot.width / 2) }, n };
}

export function inspect(spec: CarSpec, pose: Pose, slot: Slot): ParkingReport {
  let d = wrap(pose.theta - slot.theta);
  // En bataille et en épi, le nez peut être dans un sens ou dans l'autre.
  const noseIn = Math.abs(d) <= Math.PI / 2;
  if (!noseIn && slot.kind !== 'parallel') d = wrap(d - Math.PI);
  const angle = Math.abs(deg(d));
  const body = bodyAt(bodyOutline(spec), pose);
  const loc = body.map((p) => toLocal(slot.c, slot.theta, p));
  const alongOk = (tol: number) => loc.every((p) => Math.abs(p.x) <= slot.length / 2 + tol);
  const rep: ParkingReport = { inside: false, almost: false, angle, kerbFront: 0, kerbRear: 0, sideLeft: 0, sideRight: 0, noseIn };

  if (slot.kind === 'parallel') {
    const k = kerbLine(slot);
    const w = wheelCentres(spec, pose);
    const tyre = (c: V2) => dot(sub(k.p, c), k.n) - spec.tyreWidth / 2;
    const [f, r] = slot.kerbSide === 1 ? [w[1], w[3]] : [w[0], w[2]];
    rep.kerbFront = tyre(f);
    rep.kerbRear = tyre(r);
    const worst = Math.max(rep.kerbFront, rep.kerbRear);
    const near = overlapDepth(body, rectPoly(slot.c, slot.theta, slot.length, slot.width)) > 0.5;
    rep.inside = alongOk(0.02) && angle < 12 && worst < 0.6;
    rep.almost = near && alongOk(0.6) && angle < 25 && worst < 1.1;
    return rep;
  }
  const s = noseIn ? 1 : -1;
  const lat = loc.map((p) => p.z * s);
  rep.sideLeft = slot.width / 2 + Math.min(...lat);
  rep.sideRight = slot.width / 2 - Math.max(...lat);
  rep.inside = Math.min(rep.sideLeft, rep.sideRight) > -0.02 && alongOk(0.25) && angle < 12;
  rep.almost = Math.min(rep.sideLeft, rep.sideRight) > -0.45 && alongOk(1) && angle < 25;
  return rep;
}

/** Pose idéale dans une place : à 20 cm du trottoir, ou centrée entre les lignes. */
export function idealPose(spec: CarSpec, slot: Slot, noseIn = true): Pose {
  const mid = (spec.wheelbase + spec.frontOverhang - spec.rearOverhang) / 2; // du pont arrière au centre
  const theta = noseIn || slot.kind === 'parallel' ? slot.theta : wrap(slot.theta + Math.PI);
  const lateral = slot.kind === 'parallel' ? slot.kerbSide * (slot.width / 2 - 0.2 - spec.rearTrack / 2 - spec.tyreWidth / 2) : 0;
  const c = toWorld(slot.c, slot.theta, 0, lateral);
  const o = toWorld(c, theta, -mid, 0);
  return { x: o.x, z: o.z, theta };
}

export interface Tally { bumps: number; kerbs: number; moves: number; par: number }
export interface Criterion { label: string; value: string; ok: boolean }
export interface Score { stars: 0 | 1 | 2 | 3; criteria: Criterion[] }

const cm = (m: number): string => `${Math.round(m * 100)} cm`;

export function score(rep: ParkingReport, slot: Slot, t: Tally): Score {
  const criteria: Criterion[] = [];
  let neat: boolean;
  if (slot.kind === 'parallel') {
    const worst = Math.max(rep.kerbFront, rep.kerbRear);
    const okD = worst <= 0.35 && Math.min(rep.kerbFront, rep.kerbRear) > 0;
    const okA = rep.angle <= 3;
    criteria.push({ label: 'Distance au trottoir', value: `${cm(Math.max(0, rep.kerbFront))} à l'avant, ${cm(Math.max(0, rep.kerbRear))} à l'arrière`, ok: okD });
    criteria.push({ label: 'Bien parallèle', value: `${rep.angle.toFixed(1).replace('.', ',')}° d'écart`, ok: okA });
    neat = okD && okA;
  } else {
    const okC = Math.abs(rep.sideLeft - rep.sideRight) <= 0.36;
    const okA = rep.angle <= 4;
    criteria.push({ label: 'Centrée', value: `${cm(Math.max(0, rep.sideLeft))} à gauche, ${cm(Math.max(0, rep.sideRight))} à droite`, ok: okC });
    criteria.push({ label: 'Bien droite', value: `${rep.angle.toFixed(1).replace('.', ',')}° d'écart`, ok: okA });
    neat = okC && okA;
  }
  const clean = t.bumps === 0 && t.kerbs === 0;
  const what = [t.bumps ? `${t.bumps} choc${t.bumps > 1 ? 's' : ''}` : '', t.kerbs ? `${t.kerbs} fois le trottoir` : ''].filter(Boolean).join(', ');
  criteria.push({ label: 'Sans rien toucher', value: clean ? 'Rien touché' : what, ok: clean });
  const quick = t.moves <= t.par;
  criteria.push({ label: 'Nombre de coups', value: `${t.moves} (objectif : ${t.par})`, ok: quick });
  const stars = !rep.inside ? 0 : neat && clean && quick ? 3 : clean && (neat || quick) ? 2 : 1;
  return { stars: stars as Score['stars'], criteria };
}
