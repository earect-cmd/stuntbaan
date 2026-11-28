import { describe, expect, it } from 'vitest';
import {
  autoElevate,
  copyTrack,
  createNewTrack,
  erasePiece,
  footprintAt,
  pieceIndexAt,
  placePiece,
  raiseAt,
  rotatePiece,
} from '../src/editor/editor';
import { validate } from '../src/track/route';
import { BUILTIN_TRACKS } from '../src/track/tracks/index';
import { terrainLevel } from '../src/track/types';

describe('editor helpers', () => {
  it('new track has exactly one start and is not yet a valid circuit', () => {
    const t = createNewTrack();
    expect(t.pieces.filter((p) => p[0] === 'start').length).toBe(1);
    expect(validate(t).ok).toBe(false);
  });

  it('places, finds and erases a piece', () => {
    const t = createNewTrack();
    const k = placePiece(t, 'straight', 3, 4, 0);
    expect(t.pieces[k]).toEqual(['straight', 3, 4, 0, 0]);
    expect(pieceIndexAt(t, 3, 4)).toBe(k);
    expect(erasePiece(t, 3, 4)).toBe(true);
    expect(pieceIndexAt(t, 3, 4)).toBe(-1);
    expect(erasePiece(t, 3, 4)).toBe(false);
  });

  it('a 2x2 piece replaces everything under its footprint and stays in the grid', () => {
    const t = createNewTrack();
    placePiece(t, 'straight', 10, 10, 0);
    placePiece(t, 'straight', 11, 11, 0);
    placePiece(t, 'curve2', 10, 10, 0);
    expect(t.pieces.filter((p) => p[0] === 'straight').length).toBe(0);
    expect(pieceIndexAt(t, 11, 11)).toBe(t.pieces.length - 1);
    const fp = footprintAt(t, 'curve2', 29, 29, 0);
    expect(fp.i0).toBe(28);
    expect(fp.j0).toBe(28);
  });

  it('a new start replaces the old one', () => {
    const t = createNewTrack();
    placePiece(t, 'start', 2, 2, 1);
    expect(t.pieces.filter((p) => p[0] === 'start')).toEqual([['start', 2, 2, 1, 0]]);
  });

  it('rotates a piece clockwise', () => {
    const t = createNewTrack();
    const k = placePiece(t, 'curve', 5, 5, 0);
    const k2 = rotatePiece(t, k);
    expect(t.pieces[k2][3]).toBe(1);
  });

  it('auto elevation lines a new piece up with its neighbour', () => {
    const t = createNewTrack();
    t.pieces = [['slope', 5, 5, 0, 0]]; // climbs to level 1 at its north edge
    const k = placePiece(t, 'straight', 5, 4, 0);
    expect(t.pieces[k][4]).toBe(1);
    autoElevate(t, k);
    expect(t.pieces[k][4]).toBe(1);
  });

  it('raise tool: terrain on empty cells, elevation on pieces', () => {
    const t = createNewTrack();
    expect(raiseAt(t, 2, 2, 1)).toBe('terrain');
    expect(terrainLevel(t, 2, 2)).toBe(1);
    expect(terrainLevel(t, 3, 3)).toBe(1);
    expect(terrainLevel(t, 4, 4)).toBe(0);
    raiseAt(t, 8, 8, -1);
    raiseAt(t, 8, 8, -1);
    expect(terrainLevel(t, 8, 8)).toBe(-1); // lake is the minimum
    const k = placePiece(t, 'elevated', 20, 20, 0);
    expect(t.pieces[k][4]).toBe(1); // pillar pieces start raised
    expect(raiseAt(t, 20, 20, 1)).toBe('piece');
    expect(t.pieces[k][4]).toBe(2);
  });

  it('copies of built-in tracks get a new id and are editable', () => {
    const c = copyTrack(BUILTIN_TRACKS[0]);
    expect(c.id).not.toBe(BUILTIN_TRACKS[0].id);
    expect(c.builtin).toBe(false);
    expect(validate(c).ok).toBe(true);
  });

  it('rebuilding a built-in circuit piece by piece gives a valid circuit', () => {
    const src = BUILTIN_TRACKS[1];
    const t = createNewTrack();
    t.pieces = [];
    for (const [id, i, j, r] of src.pieces) {
      const { i0, j0 } = footprintAt(t, id, i, j, r);
      // footprintAt centres on the cell; for 2x2 pieces the anchor is the top-left already
      placePiece(t, id, i + (i - i0), j + (j - j0), r);
    }
    const v = validate(t);
    expect(v.errors).toEqual([]);
  });
});
