import { BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Vector3 } from 'three';

/**
 * Landscapes ("themes"): colours of the land, sky and water, which trees grow
 * and which buildings stand around the circuit. Everything is built from a
 * few simple shapes; the same shapes are used for drawing and for collisions,
 * so what you see is what you hit.
 */
export type ThemeId = 'meadow' | 'desert' | 'winter' | 'autumn';
export type TreeKind = 'pine' | 'snowpine' | 'round' | 'cactus' | 'palm' | 'bush';
export type BuildingKind = 'barn' | 'farmhouse' | 'windmill' | 'haybales' | 'gasstation' | 'watertower' | 'shack' | 'mesa' | 'cabin' | 'snowman' | 'silo';

export interface ThemeDef {
  id: ThemeId;
  name: string;
  /** land colours (noise picks one), hill tops, steep slopes, lake shore, lake bed */
  grass: string[];
  high: string;
  rock: string;
  shore: string;
  bed: string;
  /** far hills: base colour, fade towards the horizon, peaks */
  far: string;
  farFade: string;
  peak: string;
  water: string;
  sky: { zenith: string; horizon: string; ground: string; glow: string };
  hemiSky: string;
  hemiGround: string;
  sun: string;
  trees: [TreeKind, number][];
  treeTints: string[];
  /** fraction of the usual number of trees */
  treeDensity: number;
  rockColor: string;
  buildings: BuildingKind[];
}

export const THEMES: Record<ThemeId, ThemeDef> = {
  meadow: {
    id: 'meadow',
    name: 'Meadow',
    grass: ['#94d184', '#86c878', '#a3d98e', '#7fc076'],
    high: '#d7ecc4',
    rock: '#c7bfb4',
    shore: '#f3e1b8',
    bed: '#b9a58e',
    far: '#86c878',
    farFade: '#cde3d0',
    peak: '#f4f1ee',
    water: '#6fc3e3',
    sky: { zenith: '#6fb2e8', horizon: '#dcebf2', ground: '#cfe5c0', glow: '#fbe0cf' },
    hemiSky: '#eaf4ff',
    hemiGround: '#cfe0bf',
    sun: '#fff1dc',
    trees: [['pine', 1]],
    treeTints: ['#7fc58a', '#9ad48f', '#6db58c', '#b4d98a', '#f2b5a0'],
    treeDensity: 1,
    rockColor: '#cfc6d8',
    buildings: ['barn', 'farmhouse', 'windmill', 'haybales', 'silo'],
  },
  desert: {
    id: 'desert',
    name: 'Desert',
    grass: ['#ecd3a0', '#e6c890', '#f0dcad', '#dfc086'],
    high: '#e7b48a',
    rock: '#d49a72',
    shore: '#f7e7c4',
    bed: '#c9a77e',
    far: '#e3c08e',
    farFade: '#f1e2c8',
    peak: '#f3d2b0',
    water: '#5fcfc9',
    sky: { zenith: '#7fc0ea', horizon: '#f6e7d2', ground: '#ecd7b2', glow: '#ffd9b0' },
    hemiSky: '#fff4e4',
    hemiGround: '#ead2a8',
    sun: '#fff0d0',
    trees: [['cactus', 0.6], ['bush', 0.3], ['palm', 0.1]],
    treeTints: ['#79b46e', '#8cc07a', '#6aa769'],
    treeDensity: 0.55,
    rockColor: '#d9a37f',
    buildings: ['gasstation', 'watertower', 'shack', 'mesa', 'mesa'],
  },
  winter: {
    id: 'winter',
    name: 'Winter',
    grass: ['#f4f7fa', '#e9f0f5', '#f9fbfc', '#e2ebf2'],
    high: '#ffffff',
    rock: '#a9b4c2',
    shore: '#dfe8ee',
    bed: '#9fb4c4',
    far: '#e6eef4',
    farFade: '#f2f6f9',
    peak: '#ffffff',
    water: '#8fcbe0',
    sky: { zenith: '#a9c8e6', horizon: '#eef3f8', ground: '#e5edf3', glow: '#f6e3e8' },
    hemiSky: '#f2f7ff',
    hemiGround: '#dfe8f0',
    sun: '#fff6ee',
    trees: [['snowpine', 1]],
    treeTints: ['#4f8f6f', '#5b9b78', '#467f65'],
    treeDensity: 1,
    rockColor: '#b9c4d2',
    buildings: ['cabin', 'cabin', 'snowman', 'snowman', 'silo'],
  },
  autumn: {
    id: 'autumn',
    name: 'Autumn',
    grass: ['#c7c27a', '#b8b46a', '#d1c784', '#a9aa66'],
    high: '#ddd2a6',
    rock: '#bfb2a2',
    shore: '#eadbb5',
    bed: '#a99479',
    far: '#bdb672',
    farFade: '#e2dccb',
    peak: '#f1ece4',
    water: '#73b9d4',
    sky: { zenith: '#86b6e0', horizon: '#f0e4d6', ground: '#d9d0a8', glow: '#fbd2b4' },
    hemiSky: '#fff2e2',
    hemiGround: '#d8cf9e',
    sun: '#ffe6c8',
    trees: [['round', 0.8], ['pine', 0.2]],
    treeTints: ['#f29e4c', '#e5664a', '#f6c85f', '#c98b54', '#a8b85b'],
    treeDensity: 1,
    rockColor: '#cbbfb4',
    buildings: ['barn', 'farmhouse', 'haybales', 'haybales', 'silo'],
  },
};

export const THEME_ORDER: ThemeId[] = ['meadow', 'desert', 'winter', 'autumn'];

export function getTheme(id?: string): ThemeDef {
  return THEMES[(id as ThemeId) ?? 'meadow'] ?? THEMES.meadow;
}

// ------------------------------------------------------------------ shapes

/** One simple shape of a tree or building, in its own frame (y up, base at y = 0). */
export interface Part {
  geo: 'box' | 'cyl' | 'cone' | 'ball' | 'roof';
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  /** colour; 'tint' = the tree's own colour */
  color: string;
  /** solid for the cars (default true) */
  solid?: boolean;
  /** rotation (radians) about x and z */
  rx?: number;
  rz?: number;
}

const P = (geo: Part['geo'], x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, extra: Partial<Part> = {}): Part => ({ geo, x, y, z, sx, sy, sz, color, ...extra });

const treeCache = new Map<TreeKind, Part[]>();
const buildingCache = new Map<BuildingKind, Part[]>();

/** Tree shapes (scaled per tree by s / h). Shared arrays: do not modify. */
export function treeParts(kind: TreeKind): Part[] {
  let c = treeCache.get(kind);
  if (!c) treeCache.set(kind, (c = makeTreeParts(kind)));
  return c;
}

function makeTreeParts(kind: TreeKind): Part[] {
  switch (kind) {
    case 'snowpine':
      return [
        P('cyl', 0, 1.1, 0, 0.9, 2.2, 0.9, '#a07c62'),
        P('cone', 0, 3.6, 0, 5.2, 4.2, 5.2, 'tint'),
        P('cone', 0, 5.6, 0, 3.8, 3.4, 3.8, 'tint'),
        P('cone', 0, 6.75, 0, 2.1, 1.3, 2.1, '#ffffff', { solid: false }),
        P('cone', 0, 4.35, 0, 4.0, 1.1, 4.0, '#ffffff', { solid: false }),
      ];
    case 'round':
      return [P('cyl', 0, 1.4, 0, 0.8, 2.8, 0.8, '#8a6a52'), P('ball', 0, 4.4, 0, 5.4, 4.6, 5.4, 'tint')];
    case 'cactus':
      return [
        P('cyl', 0, 1.8, 0, 0.9, 3.6, 0.9, 'tint'),
        P('cyl', 0.75, 1.6, 0, 0.7, 0.35, 0.5, 'tint', { rz: Math.PI / 2 }),
        P('cyl', 1.0, 2.3, 0, 0.55, 1.3, 0.55, 'tint'),
        P('cyl', -0.7, 2.2, 0, 0.6, 0.3, 0.45, 'tint', { rz: Math.PI / 2 }),
        P('cyl', -0.9, 2.8, 0, 0.5, 1.0, 0.5, 'tint'),
      ];
    case 'palm':
      return [
        P('cyl', 0, 3, 0, 0.6, 6, 0.6, '#b48a62'),
        ...[0, 1, 2, 3, 4].map((k) => P('box', Math.cos((k * 2 * Math.PI) / 5) * 1.6, 6.1, Math.sin((k * 2 * Math.PI) / 5) * 1.6, 3.4, 0.15, 0.9, 'tint', { solid: false, rz: 0.25 })),
      ];
    case 'bush':
      return [P('ball', 0, 0.5, 0, 1.8, 1.1, 1.8, '#b39a6d')];
    default: // pine
      return [P('cyl', 0, 1.1, 0, 0.9, 2.2, 0.9, '#a07c62'), P('cone', 0, 3.6, 0, 5.2, 4.2, 5.2, 'tint'), P('cone', 0, 5.6, 0, 3.8, 3.4, 3.8, 'tint')];
  }
}

/** Building shapes (base at y = 0, front facing -z). Shared arrays: do not modify. */
export function buildingParts(kind: BuildingKind): Part[] {
  let c = buildingCache.get(kind);
  if (!c) buildingCache.set(kind, (c = makeBuildingParts(kind)));
  return c;
}

function makeBuildingParts(kind: BuildingKind): Part[] {
  switch (kind) {
    case 'barn':
      return [
        P('box', 0, 2.3, 0, 7, 4.6, 10, '#e07a5f'),
        P('roof', 0, 4.6, 0, 7.8, 2.8, 10.6, '#8d6e63'),
        P('box', 0, 1.6, -5.02, 3, 3.2, 0.06, '#fdf0d5', { solid: false }),
        P('box', 0, 1.6, -5.06, 0.25, 3.2, 0.06, '#e07a5f', { solid: false }),
      ];
    case 'farmhouse':
      return [
        P('box', 0, 2, 0, 6, 4, 7.5, '#f4f1de'),
        P('roof', 0, 4, 0, 6.8, 2.4, 8.1, '#e07a5f'),
        P('box', 1.6, 5.2, 1.5, 0.7, 2, 0.7, '#b07a62'),
        P('box', -1.4, 1.1, -3.77, 1.1, 2.2, 0.06, '#8d6e63', { solid: false }),
        P('box', 1.2, 2.2, -3.77, 1.4, 1.1, 0.06, '#8ecae6', { solid: false }),
      ];
    case 'windmill':
      return [
        P('cyl', 0, 4.5, 0, 4.4, 9, 4.4, '#f4f1de'),
        P('cone', 0, 10, 0, 5, 2.2, 5, '#8d6e63'),
        P('box', 0, 8.6, -2.5, 0.5, 11, 0.25, '#fdf0d5', { solid: false, rz: 0.5 }),
        P('box', 0, 8.6, -2.5, 0.5, 11, 0.25, '#fdf0d5', { solid: false, rz: -1.07 }),
      ];
    case 'haybales':
      return [
        P('cyl', -1.3, 0.75, 0, 1.6, 1.5, 1.5, '#e9c46a', { rz: Math.PI / 2 }),
        P('cyl', 1.3, 0.75, 0.4, 1.6, 1.5, 1.5, '#e9c46a', { rz: Math.PI / 2 }),
        P('cyl', 0, 2.05, 0.2, 1.6, 1.3, 1.3, '#f0d27f', { rz: Math.PI / 2 }),
      ];
    case 'silo':
      return [P('cyl', 0, 5, 0, 4, 10, 4, '#c9d6df'), P('ball', 0, 10, 0, 4, 2.6, 4, '#9fb3c8')];
    case 'gasstation':
      return [
        P('box', 0, 4.4, 0, 9, 0.5, 6, '#f4f1de', { solid: false }),
        P('box', 0, 4.75, 0, 9.1, 0.2, 6.1, '#e5566d', { solid: false }),
        ...[-3.8, 3.8].flatMap((x) => [-2.4, 2.4].map((z) => P('box', x, 2.1, z, 0.4, 4.2, 0.4, '#d9d1c5'))),
        P('box', -1.4, 0.8, 0, 0.7, 1.6, 0.9, '#e5566d'),
        P('box', 1.4, 0.8, 0, 0.7, 1.6, 0.9, '#e5566d'),
        P('box', 0, 1.6, 6, 7, 3.2, 4, '#fdf0d5'),
        P('box', 0, 3.4, 6, 7.2, 0.4, 4.2, '#2f3245'),
      ];
    case 'watertower':
      return [
        ...[-1.5, 1.5].flatMap((x) => [-1.5, 1.5].map((z) => P('box', x, 3.5, z, 0.35, 7, 0.35, '#8d6e63'))),
        P('cyl', 0, 8.6, 0, 5, 3.2, 5, '#c9d6df', { solid: false }),
        P('cone', 0, 10.8, 0, 5.4, 1.4, 5.4, '#9fb3c8', { solid: false }),
      ];
    case 'shack':
      return [P('box', 0, 1.5, 0, 4.5, 3, 5, '#c9a27e'), P('roof', 0, 3, 0, 5, 1.2, 5.6, '#8d6e63'), P('box', 0, 1, -2.52, 1, 2, 0.06, '#5c4033', { solid: false })];
    case 'mesa':
      return [P('cyl', 0, 8, 0, 13, 16, 11, '#d49a72'), P('cyl', 0, 16.4, 0, 12, 0.8, 10, '#e7b48a')];
    case 'cabin':
      return [
        P('box', 0, 1.8, 0, 5, 3.6, 6, '#a0714f'),
        P('roof', 0, 3.6, 0, 5.8, 2.2, 6.6, '#ffffff'),
        P('box', 1.2, 4.6, 1.2, 0.6, 1.6, 0.6, '#7a5a44'),
        P('box', -1, 1.6, -3.02, 1.2, 1, 0.06, '#ffd27a', { solid: false }),
      ];
    case 'snowman':
      return [
        P('ball', 0, 0.8, 0, 1.8, 1.7, 1.8, '#ffffff'),
        P('ball', 0, 2.1, 0, 1.3, 1.25, 1.3, '#ffffff'),
        P('ball', 0, 3.05, 0, 0.9, 0.9, 0.9, '#ffffff'),
        P('cone', 0, 3.05, -0.6, 0.18, 0.5, 0.18, '#f4845f', { solid: false, rx: -Math.PI / 2 }),
        P('cyl', 0, 3.6, 0, 0.8, 0.5, 0.8, '#2f3245', { solid: false }),
      ];
  }
}

/** Rough footprint radius of a building (for keeping them apart and off the road). */
export const BUILDING_RADIUS: Record<BuildingKind, number> = {
  barn: 7, farmhouse: 6, windmill: 6, haybales: 3, silo: 3, gasstation: 8, watertower: 4, shack: 4, mesa: 9, cabin: 5, snowman: 2,
};

/** Corner positions (non-indexed triangles) of each unit shape, built once. */
const unitCache = new Map<Part['geo'], Float32Array>();
function unitPositions(geo: Part['geo']): Float32Array {
  let u = unitCache.get(geo);
  if (u) return u;
  let g: BufferGeometry;
  switch (geo) {
    case 'box':
      g = new BoxGeometry(1, 1, 1);
      break;
    case 'cyl':
      g = new CylinderGeometry(0.5, 0.5, 1, 8);
      break;
    case 'cone':
      g = new ConeGeometry(0.5, 1, 7);
      break;
    case 'ball':
      g = new IcosahedronGeometry(0.5, 0);
      break;
    case 'roof': {
      // a gable roof: triangular prism along z, base at y = 0
      g = new BufferGeometry();
      const v = [
        [-0.5, 0, -0.5], [0.5, 0, -0.5], [0, 1, -0.5],
        [-0.5, 0, 0.5], [0, 1, 0.5], [0.5, 0, 0.5],
      ];
      const tri = (a: number, b: number, c: number) => [...v[a], ...v[b], ...v[c]];
      const pos = [
        ...tri(0, 2, 1), ...tri(3, 5, 4), // gables
        ...tri(0, 3, 4), ...tri(0, 4, 2), // left slope
        ...tri(1, 2, 4), ...tri(1, 4, 5), // right slope
        ...tri(0, 1, 5), ...tri(0, 5, 3), // floor
      ];
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.translate(0, 0.5, 0); // centre it like the other shapes
      break;
    }
  }
  const flat = g.index ? g.toNonIndexed() : g;
  u = new Float32Array(flat.getAttribute('position').array);
  g.dispose();
  flat.dispose();
  unitCache.set(geo, u);
  return u;
}

/** A part's own placement (position, rotation, size), worked out once per part. */
const partMatrix = new WeakMap<Part, Matrix4>();
const _m = new Matrix4();
const _v = new Vector3();

/**
 * Appends the triangle corners of one part, placed by `m` (an object's
 * position, rotation and scale), to `out` as x, y, z, x, y, z, ...
 * Returns the number of corners added.
 */
export function partPositions(p: Part, m: Matrix4, out: number[]): number {
  const u = unitPositions(p.geo);
  let mat = partMatrix.get(p);
  if (!mat) {
    mat = new Matrix4()
      .makeTranslation(p.x, p.y, p.z)
      .multiply(new Matrix4().makeRotationFromEuler(new Euler(p.rx ?? 0, 0, p.rz ?? 0)))
      .multiply(new Matrix4().makeScale(p.sx, p.sy, p.sz));
    partMatrix.set(p, mat);
  }
  _m.multiplyMatrices(m, mat);
  for (let k = 0; k < u.length; k += 3) {
    _v.set(u[k], u[k + 1], u[k + 2]).applyMatrix4(_m);
    out.push(Math.fround(_v.x), Math.fround(_v.y), Math.fround(_v.z));
  }
  return u.length / 3;
}
