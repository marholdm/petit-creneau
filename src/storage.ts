import type { AnimalId } from './render/animals.ts';

export interface Settings {
  sound: boolean;
  music: boolean;
  /** Bips et distances aux obstacles. */
  radar: boolean;
  /** La voiture avance seule en D et en R, comme une vraie automatique. */
  creep: boolean;
  tyres: '15' | '16';
  aids: { path: boolean; traces: boolean; pivot: boolean };
}
export interface Save {
  animal: AnimalId;
  color: string;
  stars: Record<string, number>;
  lessons: Record<string, boolean>;
  settings: Settings;
}
const KEY = 'petit-creneau/1';
const DEFAULTS: Save = {
  animal: 'vache', color: 'citron', stars: {}, lessons: {},
  settings: { sound: true, music: true, radar: true, creep: false, tyres: '15', aids: { path: true, traces: true, pivot: false } },
};

export const save: Save = load();
function load(): Save {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>;
    return {
      ...DEFAULTS, ...raw,
      settings: { ...DEFAULTS.settings, ...raw.settings, aids: { ...DEFAULTS.settings.aids, ...raw.settings?.aids } },
    };
  } catch { return structuredClone(DEFAULTS); }
}
export function persist(): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* navigation privée : tant pis */ }
}
