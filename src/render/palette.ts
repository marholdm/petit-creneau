import { Color } from 'three';

/** Couleurs du jeu : jouet en plastique mat, ombres violettes, accents francs. */
export const C = {
  sky: '#4a44d4',
  road: '#8f92c6',
  roadOld: '#b3a6cf',
  line: '#fffaf0',
  kerb: '#fff6e6',
  pave: '#f8d9b8',
  paved: '#f0c9a2',
  grass: '#bfe06a',
  grass2: '#a9d25a',
  water: '#4fc6e0',
  foam: '#d8f7fb',
  stone: '#e6d3c4',
  stoneDark: '#c9b2ab',
  slate: '#5c5fae',
  tile: '#ee7a4b',
  ink: '#27235f',
  glass: '#2f2c74',
  lime: '#e6f25c',
  orange: '#ff7a3d',
  pink: '#ff8fbf',
  blue: '#3f7df0',
  mint: '#4fd1a5',
  cream: '#fff3df',
  red: '#f0483e',
  wood: '#d99a63',
} as const;

export const WALLS = ['#fff0d9', '#ffd9b8', '#ffc7b5', '#f9e08d', '#d9d2f5', '#cfeadb', '#ffdfe6', '#f4cfa6'];
export const SHUTTERS = ['#5f74d8', '#4fb79a', '#e8694f', '#8a6cc9', '#3f8fc4', '#d9973b'];
export const ROOFS = ['#5c5fae', '#6a69b8', '#ee7a4b', '#e2683f', '#54579f'];
export const CARS = ['#ff7a3d', '#ffd23f', '#5cc8e8', '#ff8fbf', '#7fd08a', '#f4efe6', '#9a86e6', '#ef5b5b'];
export const PLAYER_COLORS = [
  { id: 'citron', name: 'Citron', hex: '#e6f25c' },
  { id: 'corail', name: 'Corail', hex: '#ff7560' },
  { id: 'ciel', name: 'Ciel', hex: '#62c9f0' },
  { id: 'lilas', name: 'Lilas', hex: '#b79af2' },
  { id: 'menthe', name: 'Menthe', hex: '#63d8ae' },
  { id: 'nuage', name: 'Nuage', hex: '#fbf6ee' },
] as const;

export const rgb = (hex: string): Color => new Color(hex);
