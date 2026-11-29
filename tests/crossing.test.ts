import { describe, expect, it } from 'vitest';
import { createNewTrack, pieceIndexAt, placePiece, piecesAt } from '../src/editor/editor';
import { validate, segAt, buildRoute } from '../src/track/route';
import { BUILTIN_TRACKS } from '../src/track/tracks/index';
import { buildTrack } from '../src/track/builder';
import { TILE, LEVEL_H } from '../src/core/constants';
import type { TrackData } from '../src/track/types';

/** A raised road may cross another road in the same cell (a bridge crossing). */
describe('crossings', () => {
  const fig8 = () => BUILTIN_TRACKS.find((t) => t.id === 'figure8')!;

  it('the figure-eight circuit with a crossing is valid', () => {
    const v = validate(fig8());
    expect(v.errors).toEqual([]);
    expect([...v.occ.values()].some((l) => l.length === 2)).toBe(true);
  });

  it('two roads at the same level in one cell are still an overlap', () => {
    const t: TrackData = JSON.parse(JSON.stringify(fig8()));
    const k = t.pieces.findIndex((p) => p[0] === 'elevated' && p[1] === 10 && p[2] === 17);
    t.pieces[k][4] = 0; // lower the bridge onto the road below
    expect(validate(t).errors.some((e) => e.msg.startsWith('Two pieces overlap'))).toBe(true);
  });

  it('checkpoints at a crossing follow the height of the car', () => {
    const route = buildRoute(validate(fig8()));
    const x = 10.5 * TILE, z = 17.5 * TILE;
    const low = segAt(route, x, z, 1);
    const high = segAt(route, x, z, LEVEL_H + 1);
    expect(low).toBeGreaterThanOrEqual(0);
    expect(high).toBeGreaterThanOrEqual(0);
    expect(low).not.toBe(high);
    expect(route.placements[route.entries[high].pl].def.id).toBe('elevated');
  });

  it('bridge pillars stay off the road underneath', () => {
    const b = buildTrack(fig8());
    // no solid geometry between the lower road surface and the bridge deck
    // within the lower road's width
    const x0 = 10.5 * TILE, z0 = 17.5 * TILE;
    const s = b.solid.positions;
    let blocked = 0;
    for (let i = 0; i < s.length; i += 3) {
      const x = s[i], y = s[i + 1], z = s[i + 2];
      if (Math.abs(x - x0) < 5.5 && Math.abs(z - z0) < 14 && y > 0.5 && y < LEVEL_H - 0.7) blocked++;
    }
    expect(blocked).toBe(0);
  });

  it('editor: a raised road placed across a road keeps both (it goes over)', () => {
    const t = createNewTrack();
    placePiece(t, 'straight', 10, 10, 0); // runs north-south
    placePiece(t, 'elevated', 10, 10, 1); // east-west
    const ks = piecesAt(t, 10, 10);
    expect(ks.length).toBe(2);
    const el = t.pieces[ks.find((k) => t.pieces[k][0] === 'elevated')!];
    expect(el[4]).toBeGreaterThanOrEqual(1);
    expect(t.pieces[pieceIndexAt(t, 10, 10)][0]).toBe('elevated'); // the top one is selected
  });

  it('editor: a road placed under a raised road keeps both (it goes under)', () => {
    const t = createNewTrack();
    placePiece(t, 'elevated', 10, 10, 1);
    placePiece(t, 'straight', 10, 10, 0);
    const ks = piecesAt(t, 10, 10);
    expect(ks.length).toBe(2);
    expect(t.pieces[ks.find((k) => t.pieces[k][0] === 'straight')!][4]).toBe(0);
  });

  it('editor: a piece running the same way still replaces the old one', () => {
    const t = createNewTrack();
    placePiece(t, 'straight', 10, 10, 0);
    placePiece(t, 'elevated', 10, 10, 0);
    expect(piecesAt(t, 10, 10).length).toBe(1);
    placePiece(t, 'curve', 10, 10, 0);
    expect(piecesAt(t, 10, 10).length).toBe(1);
  });
});
