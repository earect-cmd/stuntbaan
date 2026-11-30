/**
 * Road surfaces. A piece of road can be asphalt, dirt or ice: same shape,
 * different grip. Cars with `looseGrip` (rally car, pick-up) lose less grip on
 * the loose ones.
 */
export const SURFACE_NAMES = ['Asphalt', 'Dirt', 'Ice'] as const;
export type Surface = 0 | 1 | 2;

/** Grip compared with asphalt. */
const GRIP = [1, 0.68, 0.32];
/** Rolling resistance (N per m/s per wheel). */
export const SURFACE_ROLL = [12, 45, 6];

export function surfaceGrip(s: number, looseGrip = 1): number {
  const f = GRIP[s] ?? 1;
  return 1 - (1 - f) / looseGrip;
}

/** Colours of the road top, edge lines and centre dashes per surface (sRGB hex). */
export const SURFACE_COLORS: { top: string; line: string; dash: string; map: string }[] = [
  { top: '#6a7184', line: '#f7f3ea', dash: '#f6d68b', map: '#6a7184' },
  { top: '#b98e5e', line: '#cda578', dash: '#a37a4e', map: '#b98e5e' },
  { top: '#d3ebf5', line: '#ffffff', dash: '#b4d9ea', map: '#a9d3e6' },
];
