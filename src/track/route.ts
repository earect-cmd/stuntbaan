import { Vector3 } from 'three';
import { TILE } from '../core/constants';
import { TrackData, piecesOf } from './types';
import { Placement, canStack, cellKey, levelRange, occupancy, place } from './layout';
import { LEVEL_H } from '../core/constants';
import { PIECES, surfaceAllowed } from './pieces';

export interface Issue {
  msg: string;
  cells: [number, number][];
}

export interface RouteEntry {
  /** Index into placements. */
  pl: number;
  /** Driven from connector 1 to connector 0. */
  reversed: boolean;
}

export interface Validation {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  placements: Placement[];
  route: RouteEntry[];
  occ: Map<string, number[]>;
}

/** Checks that the track forms one closed, connected circuit with one start/finish. */
export function validate(track: TrackData): Validation {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const placements: Placement[] = [];
  for (const pp of piecesOf(track)) {
    if (!PIECES[pp.id]) {
      errors.push({ msg: `Unknown piece "${pp.id}"`, cells: [[pp.i, pp.j]] });
      continue;
    }
    placements.push(place(pp));
  }
  // bounds + overlap (two pieces may only share a cell as a crossing)
  placements.forEach((p) => {
    for (const [i, j] of p.cells) {
      if (i < 0 || j < 0 || i >= track.size || j >= track.size) errors.push({ msg: 'Piece outside the grid', cells: [[i, j]] });
    }
  });
  const occ = occupancy(placements);
  for (const [k, list] of occ) {
    if (list.length < 2) continue;
    let ok = true;
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) if (!canStack(placements[list[a]], placements[list[b]])) ok = false;
    if (!ok) {
      const [i, j] = k.split(',').map(Number);
      errors.push({ msg: 'Two pieces overlap (a crossing needs a raised road at least one level higher)', cells: [[i, j]] });
    }
  }
  const starts = placements.map((p, i) => (p.def.isStart ? i : -1)).filter((i) => i >= 0);
  const route: RouteEntry[] = [];
  if (starts.length === 0) errors.push({ msg: 'No start/finish piece', cells: [] });
  if (starts.length > 1) errors.push({ msg: 'More than one start/finish piece', cells: starts.map((s) => placements[s].cells[0]) });

  if (starts.length === 1 && errors.length === 0) {
    const s = starts[0];
    route.push({ pl: s, reversed: false });
    let cur = s;
    let exitConn = 1;
    const visited = new Set<number>([s]);
    for (let guard = 0; guard < 2000; guard++) {
      const P = placements[cur];
      const c = P.conns[exitConn];
      const nk = cellKey(c.next[0], c.next[1]);
      const cands = occ.get(nk) ?? [];
      if (cands.length === 0) {
        errors.push({ msg: 'Road ends here (open end)', cells: [P.cells[0], c.next] });
        break;
      }
      // at a crossing two pieces share the cell: take the one whose connector
      // meets this one (preferably at the same height)
      const back = (c.dir + 2) % 4;
      let qi = -1, m = -1;
      for (const cand of cands) {
        const mm = placements[cand].conns.findIndex((qc) => qc.dir === back && qc.edge.distanceTo(c.edge) < 0.5);
        if (mm < 0) continue;
        if (qi < 0 || placements[cand].conns[mm].height === c.height) {
          qi = cand;
          m = mm;
        }
      }
      if (m < 0) {
        errors.push({ msg: 'Pieces do not connect', cells: [P.cells[0], c.next] });
        break;
      }
      const Q = placements[qi];
      if (Q.conns[m].height !== c.height) {
        errors.push({
          msg: `Height mismatch (${c.height} vs ${Q.conns[m].height})`,
          cells: [P.cells[0], c.next],
        });
        break;
      }
      if (qi === s) {
        if (m !== 0) errors.push({ msg: 'Circuit reaches the start from the wrong side', cells: [Q.cells[0]] });
        break;
      }
      if (visited.has(qi)) {
        errors.push({ msg: 'Circuit runs into itself', cells: [Q.cells[0]] });
        break;
      }
      visited.add(qi);
      route.push({ pl: qi, reversed: m === 1 });
      cur = qi;
      exitConn = m === 0 ? 1 : 0;
    }
    if (errors.length === 0) {
      placements.forEach((p, i) => {
        if (!visited.has(i)) warnings.push({ msg: `${p.def.name} is not part of the circuit`, cells: [p.cells[0]] });
      });
      if (route.length < 4) errors.push({ msg: 'Circuit is too short', cells: [] });
      // stunts need speed: warn when there is too little run-up
      route.forEach((e, k) => {
        const d = placements[e.pl].def;
        const needsSpeed = (d.ai?.kicker && !e.reversed) || !!d.ai?.minSpeed;
        if (!needsSpeed) return;
        for (let b = 1; b <= 2; b++) {
          const prev = placements[route[(k - b + route.length) % route.length].pl].def;
          if (prev.id === 'curve' || prev.ai?.minSpeed || prev.ai?.gap) {
            warnings.push({ msg: `${d.name}: give it at least 2 straight pieces of run-up`, cells: [placements[e.pl].cells[0]] });
            break;
          }
        }
      });
    }
  }
  return { ok: errors.length === 0, errors, warnings, placements, route, occ };
}

// ---------------------------------------------------------------------------
// Route samples: a dense polyline of the driving line, used by the AI, the
// checkpoints, the side cameras and the progress indicator.

export interface RouteSample {
  p: Vector3;
  up: Vector3;
  t: Vector3;
  /** sideways direction of the road (t x up), worked out once */
  right: Vector3;
  /** Distance from the start line. */
  s: number;
  /** Index into the route (checkpoint index). */
  seg: number;
  rigid: boolean;
  minSpeed: number;
  maxSpeed: number;
  air: boolean;
  /** On a jump ramp (no take-off speed limit here). */
  jump: boolean;
  /** In or just before a loop / corkscrew: the player gets steering help. */
  assist: boolean;
  /** A narrow line to follow exactly (chicane). */
  tight: boolean;
  /** road surface (0 asphalt, 1 dirt, 2 ice) */
  surface: number;
}

export interface Route {
  entries: RouteEntry[];
  samples: RouteSample[];
  length: number;
  /** placement index -> route index (or -1). */
  plToSeg: number[];
  /** First sample index of each route segment. */
  segStart: number[];
  placements: Placement[];
  occ: Map<string, number[]>;
}

const SPACING = 1.5;

export function buildRoute(v: Validation): Route {
  const { placements, route } = v;
  const samples: RouteSample[] = [];
  const segStart: number[] = [];
  route.forEach((entry, seg) => {
    const P = placements[entry.pl];
    const def = P.def;
    // dense local samples
    const N = 240;
    const pts: { p: Vector3; up: Vector3; rigid: boolean }[] = [];
    for (let k = 0; k <= N; k++) {
      const u = entry.reversed ? 1 - k / N : k / N;
      const pp = def.aiPath(u);
      pts.push({
        p: pp.p.clone().applyMatrix4(P.matrix),
        up: pp.up.clone().transformDirection(P.matrix),
        rigid: !!pp.rigid,
      });
    }
    // resample by distance
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + pts[k].p.distanceTo(pts[k - 1].p));
    const len = cum[cum.length - 1];
    const count = Math.max(2, Math.round(len / SPACING));
    segStart.push(samples.length);
    let k = 0;
    for (let q = 0; q < count; q++) {
      const d = (q / count) * len;
      while (k < cum.length - 2 && cum[k + 1] < d) k++;
      const f = (d - cum[k]) / Math.max(1e-6, cum[k + 1] - cum[k]);
      const p = pts[k].p.clone().lerp(pts[k + 1].p, f);
      const up = pts[k].up.clone().lerp(pts[k + 1].up, f).normalize();
      samples.push({
        p,
        up,
        t: new Vector3(),
        right: new Vector3(),
        s: 0,
        seg,
        rigid: pts[k].rigid || pts[k + 1].rigid,
        minSpeed: 0,
        maxSpeed: 999,
        air: !!def.ai?.gap,
        jump: !!def.ai?.gap || !!def.ai?.kicker,
        assist: def.group === 'stunt' && !!def.ai?.minSpeed,
        tight: !!def.ai?.tight,
        surface: surfaceAllowed(def) ? (P.piece.s ?? 0) : 0,
      });
    }
  });

  // smooth the joins where lanes shift sideways (e.g. into a loop lane)
  const n = samples.length;
  for (let seg = 0; seg < route.length; seg++) {
    const J = segStart[seg];
    const prev = (J - 1 + n) % n;
    const delta = samples[J].p.clone().sub(samples[prev].p);
    const step = delta.length();
    if (step < SPACING * 1.6) continue;
    // the gap beyond normal spacing is a lateral jump: remove the along-track part
    const dir = samples[prev].p.clone().sub(samples[(prev - 1 + n) % n].p).normalize();
    const along = dir.clone().multiplyScalar(delta.dot(dir));
    const lateral = delta.clone().sub(along);
    lateral.y = 0;
    if (lateral.length() < 0.2) continue;
    const avail = (start: number, sign: number) => {
      let d = 0;
      let idx = start;
      for (let c = 0; c < 90; c++) {
        const nx = (idx + sign + n) % n;
        if (samples[idx].rigid) break;
        d += samples[idx].p.distanceTo(samples[nx].p);
        idx = nx;
        if (d >= 70) break;
      }
      return d;
    };
    const back = avail(prev, -1);
    const fwd = avail(J, 1);
    const apply = (start: number, sign: number, D: number, vec: Vector3) => {
      let d = 0;
      let idx = start;
      for (let c = 0; c < 120; c++) {
        if (samples[idx].rigid || d > D) break;
        const w = 1 - d / D;
        samples[idx].p.addScaledVector(vec, w * w * (3 - 2 * w));
        const nx = (idx + sign + n) % n;
        d += samples[idx].p.distanceTo(samples[nx].p);
        idx = nx;
      }
    };
    if (back >= fwd && back > 10) apply(prev, -1, back, lateral);
    else if (fwd > 10) apply(J, 1, fwd, lateral.clone().negate());
    else {
      apply(prev, -1, Math.max(back, 3), lateral.clone().multiplyScalar(0.5));
      apply(J, 1, Math.max(fwd, 3), lateral.clone().multiplyScalar(-0.5));
    }
  }

  // tangents + distances
  let s = 0;
  for (let i = 0; i < n; i++) {
    const a = samples[(i - 1 + n) % n].p, b = samples[(i + 1) % n].p;
    samples[i].t.copy(b).sub(a).normalize();
    samples[i].right.copy(samples[i].t).cross(samples[i].up).normalize();
    samples[i].s = s;
    s += samples[i].p.distanceTo(samples[(i + 1) % n].p);
  }

  // speed constraints
  const segLen = (seg: number) => {
    const a = segStart[seg];
    const b = seg + 1 < route.length ? segStart[seg + 1] : n;
    return [a, b] as const;
  };
  route.forEach((entry, seg) => {
    const def = placements[entry.pl].def;
    const [a, b] = segLen(seg);
    if (def.ai?.minSpeed) {
      for (let i = a; i < b; i++) if (samples[i].rigid || i < a + 6) samples[i].minSpeed = def.ai.minSpeed;
    }
    if (def.ai?.maxSpeed) {
      for (let i = a; i < b; i++) if (samples[i].rigid || i < a + 6) samples[i].maxSpeed = def.ai.maxSpeed;
    }
    if (def.ai?.kicker && !entry.reversed) {
      // count gaps that follow
      let gaps = 0;
      for (let k = 1; k < route.length; k++) {
        const d2 = placements[route[(seg + k) % route.length].pl].def;
        if (d2.ai?.gap) gaps++;
        else break;
      }
      const v = jumpSpeed(gaps);
      for (let i = a; i < b; i++) {
        if (i >= a + (b - a) * 0.35) {
          samples[i].minSpeed = Math.max(samples[i].minSpeed, v - 0.6);
          samples[i].maxSpeed = Math.min(samples[i].maxSpeed, v + 0.6);
        }
      }
    }
  });

  // the driving aid also works on the approach to a loop / corkscrew
  for (let seg = 0; seg < route.length; seg++) {
    const J = segStart[seg];
    if (!samples[J].assist) continue;
    let d = 0;
    for (let k = 1; k < n && d < 35; k++) {
      const i = (J - k + n) % n;
      d += samples[i].p.distanceTo(samples[(i + 1) % n].p);
      samples[i].assist = true;
    }
  }

  const plToSeg = placements.map(() => -1);
  route.forEach((e, i) => (plToSeg[e.pl] = i));
  return { entries: route, samples, length: s, plToSeg, segStart, placements, occ: v.occ };
}

/** Take-off speed (m/s) needed to clear `gaps` gap tiles and land on the far ramp. */
export function jumpSpeed(gaps: number): number {
  if (gaps <= 0) return 24; // a hump: keep it moderate
  return [0, 28.5, 36, 42][Math.min(gaps, 3)];
}

/**
 * Route segment (checkpoint index) of the piece under world position
 * (x, y, z), or -1. At a crossing the height decides which road you are on.
 */
export function segAt(route: Route, x: number, z: number, y = 0): number {
  const i = Math.floor(x / TILE), j = Math.floor(z / TILE);
  const list = route.occ.get(cellKey(i, j));
  if (!list) return -1;
  let best = list[0];
  if (list.length > 1) {
    let bd = Infinity;
    for (const pl of list) {
      const [lo, hi] = levelRange(route.placements[pl]);
      const roadY = ((lo + hi) / 2) * LEVEL_H;
      const d = Math.abs(y - 1 - roadY);
      if (d < bd) {
        bd = d;
        best = pl;
      }
    }
  }
  return route.plToSeg[best];
}

