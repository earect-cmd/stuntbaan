import { describe, expect, it } from 'vitest';
import { BUILTIN_TRACKS } from '../src/track/tracks/index';
import { validate, buildRoute } from '../src/track/route';
import { PIECES } from '../src/track/pieces';
import { place } from '../src/track/layout';
import { TrackData, flatTerrain } from '../src/track/types';
import { buildTrack } from '../src/track/builder';

const mk = (pieces: TrackData['pieces']): TrackData => ({ v: 1, id: 't', name: 't', laps: 1, size: 30, pieces, terrain: flatTerrain(30) });

describe('built-in tracks', () => {
  it('there are 5 or 6 of them', () => {
    expect(BUILTIN_TRACKS.length).toBeGreaterThanOrEqual(5);
  });
  for (const t of BUILTIN_TRACKS) {
    it(`${t.name} is a closed valid circuit`, () => {
      const v = validate(t);
      expect(v.errors).toEqual([]);
      expect(v.warnings).toEqual([]);
      const r = buildRoute(v);
      expect(r.samples.length).toBeGreaterThan(100);
      // the driving line is continuous
      for (let i = 0; i < r.samples.length; i++) {
        const a = r.samples[i].p, b = r.samples[(i + 1) % r.samples.length].p;
        expect(a.distanceTo(b)).toBeLessThan(3.5);
      }
    });
    it(`${t.name} survives a JSON round trip`, () => {
      const copy = JSON.parse(JSON.stringify(t));
      expect(validate(copy).ok).toBe(true);
    });
  }
});

describe('pieces', () => {
  for (const def of Object.values(PIECES)) {
    it(`${def.id}: AI path starts and ends at its connectors`, () => {
      for (let r = 0; r < 4; r++) {
        const pl = place({ id: def.id, i: 5, j: 5, r, e: 0 });
        const a = def.aiPath(0).p.clone().applyMatrix4(pl.matrix);
        const b = def.aiPath(1).p.clone().applyMatrix4(pl.matrix);
        const ea = pl.conns[0].edge, eb = pl.conns[1].edge;
        expect(Math.hypot(a.x - ea.x, a.z - ea.z)).toBeLessThan(3.1);
        expect(Math.hypot(b.x - eb.x, b.z - eb.z)).toBeLessThan(3.1);
      }
    });
    it(`${def.id}: builds geometry`, () => {
      const t = mk([[def.id, 5, 5, 0, def.support === 'pillars' ? 1 : 0]]);
      const b = buildTrack(t, { visuals: false });
      if (def.id !== 'gapw' && def.id !== 'gapc') expect(b.solid.indices.length).toBeGreaterThan(0);
      expect(b.road.positions.every(Number.isFinite)).toBe(true);
    });
  }
});

describe('validation', () => {
  it('reports a missing start', () => {
    const v = validate(mk([['straight', 5, 5, 0, 0]]));
    expect(v.ok).toBe(false);
    expect(v.errors[0].msg).toMatch(/start/i);
  });
  it('reports an open end with its location', () => {
    const v = validate(mk([['start', 5, 5, 0, 0], ['straight', 5, 4, 0, 0]]));
    expect(v.ok).toBe(false);
    expect(v.errors[0].msg).toMatch(/open end/i);
    expect(v.errors[0].cells.length).toBeGreaterThan(0);
  });
  it('reports two starts', () => {
    const v = validate(mk([['start', 5, 5, 0, 0], ['start', 8, 5, 0, 0]]));
    expect(v.errors.some((e) => /more than one/i.test(e.msg))).toBe(true);
  });
  it('reports a height mismatch', () => {
    const t = BUILTIN_TRACKS[0];
    const broken = { ...t, pieces: t.pieces.map((p, i) => (i === 3 ? ([p[0], p[1], p[2], p[3], 1] as typeof p) : p)) };
    const v = validate(broken);
    expect(v.ok).toBe(false);
    expect(v.errors.some((e) => /height/i.test(e.msg))).toBe(true);
  });
  it('reports overlapping pieces', () => {
    const v = validate(mk([['start', 5, 5, 0, 0], ['straight', 5, 5, 0, 0]]));
    expect(v.errors.some((e) => /overlap/i.test(e.msg))).toBe(true);
  });
});
