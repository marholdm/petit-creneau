import demos from './demos.json' with { type: 'json' };
import type { LevelDef } from './levels.ts';
import { countMoves, type Move } from './script.ts';

/** On arrive par l'avant puis on recule dedans : l'approche ne compte pas dans les coups. */
export const reversesIn = (def: LevelDef): boolean => def.group === 'creneau' || def.noseIn === false || def.id === 'epi-arriere';
export function demoFor(def: LevelDef, tyres: string): Move[] {
  return ((demos as unknown as Record<string, Record<string, [number, number][]>>)[def.id]?.[tyres] ?? []).map(([w, d]) => ({ w, d }));
}
/** Objectif de coups : celui de la démo, plus un ou deux pour s'ajuster. */
export function parFor(def: LevelDef, tyres: string): number {
  const n = countMoves(demoFor(def, tyres), reversesIn(def));
  return Math.max(2, n + (n >= 3 ? 2 : 1));
}
