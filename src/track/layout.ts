import { Matrix4, Vector3 } from 'three';
import { DIRS, LEVEL_H, TILE } from '../core/constants';
import { PlacedPiece } from './types';
import { PieceDef, getPiece } from './pieces';

/** Size of the footprint after rotation. */
export function rotatedSize(def: PieceDef, r: number): [number, number] {
  return r % 2 === 0 ? [def.size[0], def.size[1]] : [def.size[1], def.size[0]];
}

/** Rotates a local (x, z) vector clockwise (seen from above) r quarter turns. */
export function rotXZ(x: number, z: number, r: number): [number, number] {
  let a = x, b = z;
  for (let k = 0; k < ((r % 4) + 4) % 4; k++) {
    const t = a;
    a = -b;
    b = t;
  }
  return [a, b];
}

export interface Placement {
  piece: PlacedPiece;
  def: PieceDef;
  /** World centre of the footprint (y = base height). */
  center: Vector3;
  matrix: Matrix4;
  cells: [number, number][];
  /** Connector world data. */
  conns: { edge: Vector3; dir: number; next: [number, number]; height: number }[];
}

export function place(piece: PlacedPiece): Placement {
  const def = getPiece(piece.id);
  const [rw, rl] = rotatedSize(def, piece.r);
  const center = new Vector3((piece.i + rw / 2) * TILE, piece.e * LEVEL_H, (piece.j + rl / 2) * TILE);
  const matrix = new Matrix4().makeRotationY((-piece.r * Math.PI) / 2).setPosition(center);
  const cells: [number, number][] = [];
  for (let a = 0; a < rw; a++) for (let b = 0; b < rl; b++) cells.push([piece.i + a, piece.j + b]);
  const conns = def.connectors.map((c) => {
    const lx = (c.cell[0] - (def.size[0] - 1) / 2) * TILE + (DIRS[c.side][0] * TILE) / 2;
    const lz = (c.cell[1] - (def.size[1] - 1) / 2) * TILE + (DIRS[c.side][1] * TILE) / 2;
    const [wx, wz] = rotXZ(lx, lz, piece.r);
    const dir = (c.side + piece.r) % 4;
    const edge = new Vector3(center.x + wx, 0, center.z + wz);
    const next: [number, number] = [
      Math.floor((edge.x + (DIRS[dir][0] * TILE) / 2) / TILE),
      Math.floor((edge.z + (DIRS[dir][1] * TILE) / 2) / TILE),
    ];
    return { edge, dir, next, height: piece.e + c.h };
  });
  return { piece, def, center, matrix, cells, conns };
}

/** Lowest and highest road level of a placed piece. */
export function levelRange(p: Placement): [number, number] {
  const hs = p.conns.map((c) => c.height);
  return [Math.min(...hs), Math.max(...hs)];
}

/**
 * Can these two pieces share a cell? Only as a crossing: a raised piece on
 * pillars passing at least one level above a plain road, without sharing an
 * entry or exit (that would be two roads on top of each other).
 */
export function canStack(a: Placement, b: Placement): boolean {
  if (!a.def.crossable || !b.def.crossable) return false;
  if (sharesEdge(a, b)) return false;
  const ra = levelRange(a), rb = levelRange(b);
  const [up, low, rUp, rLow] = ra[0] >= rb[0] ? [a, b, ra, rb] : [b, a, rb, ra];
  void low;
  return up.def.support === 'pillars' && rUp[0] >= rLow[1] + 1;
}

/** True when two pieces have a connector on the same cell edge. */
export function sharesEdge(a: Placement, b: Placement): boolean {
  return a.conns.some((ca) => b.conns.some((cb) => ca.edge.distanceTo(cb.edge) < 0.5));
}

/** Map from "i,j" to the indices of the pieces covering that cell (two at a crossing). */
export function occupancy(placements: Placement[]): Map<string, number[]> {
  const m = new Map<string, number[]>();
  placements.forEach((p, idx) => {
    for (const [i, j] of p.cells) {
      const k = i + ',' + j;
      const list = m.get(k);
      if (list) list.push(idx);
      else m.set(k, [idx]);
    }
  });
  return m;
}

export const cellKey = (i: number, j: number) => i + ',' + j;
