import { DIRS, TILE } from '../core/constants';
import { Placement, canStack, place } from './layout';
import { getPiece, surfaceAllowed } from './pieces';
import { TrackData, flatTerrain, setTerrainLevel } from './types';

/**
 * "Turtle" helper to lay out circuits as a sequence of pieces, like giving
 * driving directions: start, straight, curve right, loop, ...
 * Used to author the built-in tracks.
 */
export class TrackTurtle {
  i: number;
  j: number;
  dir: number;
  h = 0;
  /** road surface for the pieces added next (where allowed) */
  surf = 0;
  pieces: TrackData['pieces'] = [];
  private startState: [number, number, number] | null = null;
  /** cell -> piece there (a crossing may add a second, raised piece) */
  private used = new Map<string, Placement>();

  constructor(i: number, j: number, dir: number, public size = 30) {
    this.i = i;
    this.j = j;
    this.dir = dir;
  }

  /**
   * Adds a piece entering from the current cell/heading.
   * turn: for curves, 'L' or 'R'. reverse: drive the piece backwards (e.g. landing ramp).
   */
  add(id: string, opt: { turn?: 'L' | 'R'; reverse?: boolean } = {}): this {
    const def = getPiece(id);
    type Cand = { r: number; m: number; i0: number; j0: number; ndir: number; ni: number; nj: number; e: number };
    const cands: Cand[] = [];
    for (let r = 0; r < 4; r++) {
      for (let m = 0; m < 2; m++) {
        const trial = place({ id, i: 0, j: 0, r, e: 0 });
        const c = trial.conns[m];
        if (c.dir !== (this.dir + 2) % 4) continue;
        const ci = Math.floor((c.edge.x - (DIRS[c.dir][0] * TILE) / 2) / TILE);
        const cj = Math.floor((c.edge.z - (DIRS[c.dir][1] * TILE) / 2) / TILE);
        const i0 = this.i - ci, j0 = this.j - cj;
        const e = this.h - def.connectors[m].h;
        const real = place({ id, i: i0, j: j0, r, e });
        const out = real.conns[1 - m];
        cands.push({ r, m, i0, j0, ndir: out.dir, ni: out.next[0], nj: out.next[1], e });
      }
    }
    let pick = cands.filter((c) => (opt.reverse ? c.m === 1 : c.m === 0));
    if (pick.length === 0) pick = cands;
    if (opt.turn) {
      const want = opt.turn === 'R' ? (this.dir + 1) % 4 : (this.dir + 3) % 4;
      const t = cands.filter((c) => c.ndir === want);
      if (t.length) pick = t;
    } else {
      const t = pick.filter((c) => c.ndir === this.dir);
      if (t.length) pick = t;
    }
    const c = pick[0];
    if (!c) throw new Error(`Cannot place ${id} here`);
    if (def.isStart && !this.startState) this.startState = [this.i, this.j, this.dir];
    const pl = place({ id, i: c.i0, j: c.j0, r: c.r, e: c.e });
    for (const [ci, cj] of pl.cells) {
      const k = ci + ',' + cj;
      const prev = this.used.get(k);
      if (prev && !canStack(prev, pl)) throw new Error(`${id} overlaps at ${k}`);
      this.used.set(k, pl);
    }
    this.pieces.push(this.surf && surfaceAllowed(def) ? [id, c.i0, c.j0, c.r, c.e, this.surf] : [id, c.i0, c.j0, c.r, c.e]);
    this.i = c.ni;
    this.j = c.nj;
    this.dir = c.ndir;
    this.h = c.e + def.connectors[1 - c.m].h;
    return this;
  }

  /**
   * Finishes the circuit automatically with straights and sharp curves back
   * to the start (shortest route through free cells, turns cost a bit more).
   */
  close(): this {
    if (!this.startState) throw new Error('no start');
    if (this.h !== 0) throw new Error('close() needs to be at ground level, h=' + this.h);
    const [si, sj, sd] = this.startState;
    const key = (i: number, j: number, d: number) => `${i},${j},${d}`;
    const dist = new Map<string, number>();
    const prev = new Map<string, [string, string]>();
    const open: [number, number, number, number][] = [[0, this.i, this.j, this.dir]];
    dist.set(key(this.i, this.j, this.dir), 0);
    const goal = key(si, sj, sd);
    let found = false;
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [cost, i, j, d] = open.shift()!;
      const k = key(i, j, d);
      if (k === goal) {
        found = true;
        break;
      }
      if (cost > (dist.get(k) ?? Infinity)) continue;
      if (this.used.has(i + ',' + j) || i < 1 || j < 1 || i > this.size - 2 || j > this.size - 2) continue;
      const moves: [string, number, number][] = [
        ['S', d, 1],
        ['R', (d + 1) % 4, 1.6],
        ['L', (d + 3) % 4, 1.6],
      ];
      for (const [m, nd, c] of moves) {
        const ni = i + DIRS[nd][0], nj = j + DIRS[nd][1];
        const nk = key(ni, nj, nd);
        const ncost = cost + c;
        if (ncost < (dist.get(nk) ?? Infinity)) {
          dist.set(nk, ncost);
          prev.set(nk, [k, m]);
          open.push([ncost, ni, nj, nd]);
        }
      }
    }
    if (!found) throw new Error('cannot close circuit');
    const moves: string[] = [];
    let k = goal;
    while (prev.has(k)) {
      const [pk, m] = prev.get(k)!;
      moves.unshift(m);
      k = pk;
    }
    for (const m of moves) {
      if (m === 'S') this.add('straight');
      else this.add('curve', { turn: m as 'L' | 'R' });
    }
    return this;
  }

  /** Several straights. */
  s(n = 1): this {
    for (let k = 0; k < n; k++) this.add('straight');
    return this;
  }
  R(wide = false): this {
    return this.add(wide ? 'curve2' : 'curve', { turn: 'R' });
  }
  L(wide = false): this {
    return this.add(wide ? 'curve2' : 'curve', { turn: 'L' });
  }
  up(pillars = false): this {
    return this.add(pillars ? 'ramp' : 'slope');
  }
  down(pillars = false): this {
    return this.add(pillars ? 'ramp' : 'slope', { reverse: true });
  }
  /** Road surface for what follows: 0 asphalt, 1 dirt, 2 ice. */
  surface(s: number): this {
    this.surf = s;
    return this;
  }

  /** Ramp, `gaps` gap tiles, landing ramp. */
  jump(kind: 'gapw' | 'gapc' = 'gapw', gaps = 1): this {
    this.add('kicker');
    for (let k = 0; k < gaps; k++) this.add(kind);
    return this.add('kicker', { reverse: true });
  }

  toTrack(meta: { id: string; name: string; laps?: number; difficulty?: number; hills?: [number, number, number][]; theme?: string }): TrackData {
    const t: TrackData = {
      v: 1,
      id: meta.id,
      name: meta.name,
      laps: meta.laps ?? 2,
      size: this.size,
      pieces: this.pieces,
      terrain: flatTerrain(this.size),
      builtin: true,
      difficulty: meta.difficulty,
      theme: meta.theme,
    };
    for (const [ci, cj, lv] of meta.hills ?? []) setTerrainLevel(t, ci, cj, lv);
    return t;
  }
}
