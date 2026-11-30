/** World-wide constants. All distances in metres, times in seconds. */

/** Size of one track tile (grid cell). */
export const TILE = 30;
/** Height of one elevation level. */
export const LEVEL_H = 4;
/** Terrain mesh subdivisions per tile (physics and visuals share this). */
export const SUB = 5;
/** Extra tiles of landscape around the playable grid. */
export const MARGIN = 3;
/** Default grid size (tiles per side). */
export const GRID = 30;
/** Water surface height. */
export const WATER_Y = -1.2;
/** Bottom of a water gap / lake. */
export const WATER_BOTTOM = -5;
/** Bottom of a chasm. */
export const CHASM_BOTTOM = -18;
/** Width of a normal road. */
export const ROAD_W = 10;
/** Thickness of a road deck. */
export const DECK_T = 0.6;
/** Physics step. */
export const PHYS_DT = 1 / 120;
export const GRAVITY = 9.81;

/** Directions on the grid: 0 = north (-z), 1 = east (+x), 2 = south (+z), 3 = west (-x). */
export const DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Collision groups (membership << 16 | filter). */
export const GROUP_WORLD = (0x0001 << 16) | 0xffff;
/** Car bodies: hit the world, scenery and each other. */
export const GROUP_CAR = (0x0002 << 16) | 0x0001 | 0x0002 | 0x0004;
/** Trees and rocks: hit by car bodies and wheels, ignored by the wheel rays. */
export const GROUP_SCENERY = (0x0004 << 16) | 0x0002 | 0x0008;
/** Wheel spheres: only touch scenery (the road is handled by the wheel rays). */
export const GROUP_WHEEL = (0x0008 << 16) | 0x0004;
export const GROUP_QUERY_WORLD = (0xffff << 16) | 0x0001;
