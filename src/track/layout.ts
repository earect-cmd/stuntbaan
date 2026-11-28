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

/** Map from "i,j" to the index of the piece covering that cell. */
export function occupancy(placements: Placement[]): Map<string, number> {
  const m = new Map<string, number>();
  placements.forEach((p, idx) => {
    for (const [i, j] of p.cells) m.set(i + ',' + j, idx);
  });
  return m;
}

export const cellKey = (i: number, j: number) => i + ',' + j;
