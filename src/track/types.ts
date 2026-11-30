/** A track as saved on disk / in IndexedDB (compact, versioned JSON). */
export interface TrackData {
  /** Format version. */
  v: 1;
  id: string;
  name: string;
  /** Number of laps of a race. */
  laps: number;
  /** Grid size (tiles per side). */
  size: number;
  /**
   * Pieces: [pieceId, column i, row j, rotation 0-3, elevation level, surface?].
   * (i, j) is the top-left cell of the footprint. Surface: 0 asphalt (default), 1 dirt, 2 ice.
   */
  pieces: [string, number, number, number, number, number?][];
  /**
   * Terrain corner heights, (size+1)^2 characters, row-major (row = z).
   * Character code '0' = level -1 (lake), '1' = level 0, ... '9' = level 8.
   */
  terrain: string;
  /** Built-in tracks are read-only in the editor. */
  builtin?: boolean;
  /** 1 (easy) .. 5 (hard), only informative. */
  difficulty?: number;
  /** Seed for scenery. */
  seed?: number;
  /** Landscape: 'meadow' (default), 'desert', 'winter' or 'autumn'. */
  theme?: string;
}

export interface PlacedPiece {
  id: string;
  i: number;
  j: number;
  r: number;
  e: number;
  /** road surface: 0 asphalt, 1 dirt, 2 ice */
  s?: number;
}

export function piecesOf(t: TrackData): PlacedPiece[] {
  return t.pieces.map(([id, i, j, r, e, s]) => ({ id, i, j, r, e, s: s ?? 0 }));
}

export function flatTerrain(size: number, level = 0): string {
  return String.fromCharCode(49 + level).repeat((size + 1) * (size + 1));
}

export function terrainLevel(t: TrackData, ci: number, cj: number): number {
  const n = t.size + 1;
  if (ci < 0 || cj < 0 || ci >= n || cj >= n) return 0;
  return t.terrain.charCodeAt(cj * n + ci) - 49;
}

export function setTerrainLevel(t: TrackData, ci: number, cj: number, level: number) {
  const n = t.size + 1;
  if (ci < 0 || cj < 0 || ci >= n || cj >= n) return;
  const lv = Math.max(-1, Math.min(8, level));
  const k = cj * n + ci;
  t.terrain = t.terrain.slice(0, k) + String.fromCharCode(49 + lv) + t.terrain.slice(k + 1);
}

export function newTrackId(): string {
  return 'u' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
}
