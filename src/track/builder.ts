import { Matrix4, Vector3 } from 'three';
import { CHASM_BOTTOM, LEVEL_H, MARGIN, ROAD_W, SUB, TILE, WATER_BOTTOM, WATER_Y } from '../core/constants';
import { hashString, makeRng, valueNoise2 } from '../core/rng';
import { MeshData } from './mesh';
import { TrackData, terrainLevel } from './types';
import { Route, Validation, buildRoute, validate } from './route';
import { cellKey, levelRange } from './layout';
import { BUILDING_RADIUS, BuildingKind, ThemeDef, TreeKind, getTheme } from './themes';
import { COL, surfaceAllowed } from './pieces';
import type { BuildContext } from './pieces';
import { Color } from 'three';
import { SURFACE_COLORS } from '../core/surfaces';

export interface Terrain {
  /** Vertices per side. */
  nv: number;
  /** Heights, row-major: index = b * nv + a (a along x, b along z). */
  heights: Float32Array;
  /** World coordinate of vertex (0, 0). */
  origin: number;
  step: number;
  /** Size of the playable grid in tiles. */
  size: number;
}

export interface Scenery {
  /** s = size, h = height scale, r = rotation, tint = colour index (theme's tree tints) */
  trees: { x: number; y: number; z: number; s: number; h: number; r: number; tint: number; kind: TreeKind }[];
  rocks: { x: number; y: number; z: number; s: number; r: number }[];
  buildings: { kind: BuildingKind; x: number; y: number; z: number; r: number }[];
}

export interface BuiltTrack {
  track: TrackData;
  validation: Validation;
  route: Route | null;
  terrain: Terrain;
  road: MeshData;
  /** all drivable / solid track geometry */
  solid: MeshData;
  /** the same split by road surface (0 asphalt, 1 dirt, 2 ice) for the physics */
  solids: MeshData[];
  /** Grid cells that should not get a water surface (chasms). */
  chasmCells: Set<string>;
  scenery: Scenery;
}

export function terrainHeightAt(t: Terrain, x: number, z: number): number {
  const fa = (x - t.origin) / t.step;
  const fb = (z - t.origin) / t.step;
  const a = Math.max(0, Math.min(t.nv - 2, Math.floor(fa)));
  const b = Math.max(0, Math.min(t.nv - 2, Math.floor(fb)));
  const u = Math.max(0, Math.min(1, fa - a)), v = Math.max(0, Math.min(1, fb - b));
  const h = (i: number, j: number) => t.heights[j * t.nv + i];
  // same triangle split as the mesh / heightfield
  const h00 = h(a, b), h10 = h(a + 1, b), h01 = h(a, b + 1), h11 = h(a + 1, b + 1);
  return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
}

/** `visuals` is kept for older callers; everything is always built. */
export function buildTrack(track: TrackData, _opts: { visuals?: boolean } = {}): BuiltTrack {
  const validation = validate(track);
  const route = validation.ok ? buildRoute(validation) : null;
  const seed = track.seed ?? hashString(track.id);

  // ---------------------------------------------------------- terrain
  const size = track.size;
  const nt = size + MARGIN * 2;
  const nv = nt * SUB + 1;
  const step = TILE / SUB;
  const origin = -MARGIN * TILE;
  const heights = new Float32Array(nv * nv);
  const noise = valueNoise2(seed);
  const noise2 = valueNoise2(seed + 7);
  const roadCells = new Set<string>();
  for (const p of validation.placements) for (const [i, j] of p.cells) roadCells.add(cellKey(i, j));

  for (let b = 0; b < nv; b++) {
    for (let a = 0; a < nv; a++) {
      const tx = a / SUB - MARGIN, tz = b / SUB - MARGIN;
      const cx = Math.max(0, Math.min(size, tx)), cz = Math.max(0, Math.min(size, tz));
      const i0 = Math.min(size - 1, Math.floor(cx)), j0 = Math.min(size - 1, Math.floor(cz));
      const fu = cx - i0, fv = cz - j0;
      const l00 = terrainLevel(track, i0, j0), l10 = terrainLevel(track, i0 + 1, j0);
      const l01 = terrainLevel(track, i0, j0 + 1), l11 = terrainLevel(track, i0 + 1, j0 + 1);
      const sm = (q: number) => q * q * (3 - 2 * q);
      const su = sm(fu), sv = sm(fv);
      let y = ((l00 * (1 - su) + l10 * su) * (1 - sv) + (l01 * (1 - su) + l11 * su) * sv) * LEVEL_H;
      const wx = tx * TILE, wz = tz * TILE;
      y += noise(wx / 26, wz / 26) * 0.6;
      // outside the grid the land rises into hills
      const dOut = Math.max(-tx, -tz, tx - size, tz - size, 0);
      if (dOut > 0) {
        const k = Math.min(1, dOut / MARGIN);
        y += k * k * (3 - 2 * k) * (16 + noise2(wx / 60, wz / 60) * 8);
      }
      heights[b * nv + a] = y;
    }
  }

  // constraints from the track pieces
  const inv = new Matrix4();
  const tmp = new Vector3();
  const exact = new Float32Array(nv * nv).fill(NaN);
  const chasmCells = new Set<string>();
  for (const P of validation.placements) {
    inv.copy(P.matrix).invert();
    const base = P.piece.e * LEVEL_H;
    for (const [ci, cj] of P.cells) {
      if (P.def.support === 'dig-chasm') chasmCells.add(cellKey(ci, cj));
      const a0 = (ci + MARGIN) * SUB, b0 = (cj + MARGIN) * SUB;
      for (let b = b0; b <= b0 + SUB; b++) {
        for (let a = a0; a <= a0 + SUB; a++) {
          if (a < 0 || b < 0 || a >= nv || b >= nv) continue;
          const k = b * nv + a;
          const interior = a > a0 && a < a0 + SUB && b > b0 && b < b0 + SUB;
          const wx = origin + a * step, wz = origin + b * step;
          switch (P.def.support) {
            case 'ground': {
              tmp.set(wx, base, wz).applyMatrix4(inv);
              const gy = P.def.groundY ? P.def.groundY(tmp.x, tmp.z) : 0;
              const y = base + gy - 0.2;
              exact[k] = isNaN(exact[k]) ? y : Math.min(exact[k], y);
              break;
            }
            case 'pillars': {
              // ground well below the deck, but a low deck (start of a ramp)
              // must not dig a hole that fills with water
              tmp.set(wx, base, wz).applyMatrix4(inv);
              const deck = base + (P.def.groundY ? P.def.groundY(tmp.x, tmp.z) : 0);
              heights[k] = Math.min(heights[k], Math.min(deck - 1, Math.max(deck - 2.5, WATER_Y + 0.25)));
              break;
            }
            case 'dig-water':
              if (interior) heights[k] = Math.min(heights[k], WATER_BOTTOM);
              else heights[k] = Math.min(heights[k], WATER_Y + 0.6);
              break;
            case 'dig-chasm':
              if (interior) heights[k] = CHASM_BOTTOM + noise(wx / 7, wz / 7) * 1.5;
              break;
          }
        }
      }
    }
  }
  for (let k = 0; k < exact.length; k++) if (!isNaN(exact[k])) heights[k] = exact[k];

  const terrain: Terrain = { nv, heights, origin, step, size };

  // ---------------------------------------------------------- road geometry
  const road = new MeshData();
  const solid = new MeshData();
  const solids = [new MeshData(), new MeshData(), new MeshData()];
  const remap = surfaceRemap();
  const theme = getTheme(track.theme);
  const occAll = validation.occ;
  for (const P of validation.placements) {
    const vis = new MeshData();
    const sol = new MeshData();
    // roads passing underneath this piece (crossings): keep pillars off them
    const under: Vector3[] = [];
    const myLow = levelRange(P)[0];
    const others = new Set<number>();
    for (const [ci, cj] of P.cells) for (const q of occAll.get(cellKey(ci, cj)) ?? []) others.add(q);
    for (const q of others) {
      const Q = validation.placements[q];
      if (Q === P || levelRange(Q)[1] >= myLow) continue;
      for (let k = 0; k <= 60; k++) under.push(Q.def.aiPath(k / 60).p.clone().applyMatrix4(Q.matrix));
    }
    const ctx: BuildContext | undefined = under.length
      ? {
          pillarClear(x, z) {
            const w = tmp.set(x, 0, z).applyMatrix4(P.matrix);
            return under.every((u) => Math.hypot(u.x - w.x, u.z - w.z) > ROAD_W / 2 + 1.6);
          },
        }
      : undefined;
    P.def.build(vis, sol, ctx);
    const surf = surfaceAllowed(P.def) ? Math.max(0, Math.min(2, P.piece.s ?? 0)) : 0;
    if (surf > 0) remap(vis, surf);
    landRemap(vis, theme);
    vis.transform(P.matrix);
    sol.transform(P.matrix);
    road.append(vis);
    solid.append(sol);
    solids[surf].append(sol);
  }

  // ---------------------------------------------------------- scenery
  // Always generated: trees, rocks and buildings are solid (physics), not just decoration.
  const scenery: Scenery = { trees: [], rocks: [], buildings: [] };
  {
    const rnd = makeRng(seed ^ 0x9e3779b9);
    const roadWithin = (i: number, j: number, r: number) => {
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (roadCells.has(cellKey(i + di, j + dj))) return true;
      return false;
    };
    const lo = -MARGIN, hi = size + MARGIN;
    // a few buildings as landmarks, two or three cells from the road
    const dry = (x: number, z: number, r: number) =>
      [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => terrainHeightAt(terrain, x + dx, z + dz) > WATER_Y + 0.8 && !chasmCells.has(cellKey(Math.floor((x + dx) / TILE), Math.floor((z + dz) / TILE))));
    for (let n = 0; n < 400 && scenery.buildings.length < 8; n++) {
      const i = Math.floor(lo + 1 + rnd() * (hi - lo - 2)), j = Math.floor(lo + 1 + rnd() * (hi - lo - 2));
      if (roadWithin(i, j, 1) || !roadWithin(i, j, 3)) continue;
      const kind = theme.buildings[Math.floor(rnd() * theme.buildings.length)];
      const R = BUILDING_RADIUS[kind];
      const x = (i + 0.5) * TILE + (rnd() - 0.5) * 8, z = (j + 0.5) * TILE + (rnd() - 0.5) * 8;
      if (!dry(x, z, R)) continue;
      if (scenery.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < R + BUILDING_RADIUS[b.kind] + 8)) continue;
      const y = Math.min(...[[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]].map(([dx, dz]) => terrainHeightAt(terrain, x + dx, z + dz))) - 0.1;
      scenery.buildings.push({ kind, x, y, z, r: Math.floor(rnd() * 4) * (Math.PI / 2) + (rnd() - 0.5) * 0.3 });
    }
    const pickTree = (): TreeKind => {
      let q = rnd() * theme.trees.reduce((a, t) => a + t[1], 0);
      for (const [k, w] of theme.trees) if ((q -= w) <= 0) return k;
      return theme.trees[0][0];
    };
    const tries = 1400;
    for (let n = 0; n < tries; n++) {
      const x = (lo + rnd() * (hi - lo)) * TILE;
      const z = (lo + rnd() * (hi - lo)) * TILE;
      const i = Math.floor(x / TILE), j = Math.floor(z / TILE);
      if (roadWithin(i, j, 1)) continue;
      const y = terrainHeightAt(terrain, x, z);
      if (y < WATER_Y + 0.6) continue;
      if (scenery.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < BUILDING_RADIUS[b.kind] + 4)) continue;
      // cluster trees using noise
      const dens = noise2(x / 90, z / 90);
      const r = rnd();
      if (dens > 0.05 && r < 0.6) {
        const s = 0.8 + rnd() * 0.7;
        const tint = Math.floor(rnd() * theme.treeTints.length);
        const h = s * (0.9 + rnd() * 0.3);
        const rot = rnd() * Math.PI * 2;
        const kind = pickTree();
        if (rnd() < theme.treeDensity) scenery.trees.push({ x, y, z, s, h, r: rot, tint, kind });
      } else if (r > 0.93) scenery.rocks.push({ x, y, z, s: 0.6 + rnd() * 1.6, r: rnd() * Math.PI * 2 });
    }
  }

  return { track, validation, route, terrain, road, solid, solids, chasmCells, scenery };
}

/** Recolours a piece's road top and markings for dirt or ice. */
function surfaceRemap() {
  const near = (c: number[], k: number, col: Color) => Math.abs(c[k] - col.r) + Math.abs(c[k + 1] - col.g) + Math.abs(c[k + 2] - col.b) < 2e-3;
  const asphalt = [COL.asphalt, COL.asphaltDark];
  return (md: MeshData, surf: number) => {
    const sc = SURFACE_COLORS[surf];
    const top = new Color(sc.top), line = new Color(sc.line), dash = new Color(sc.dash);
    const c = md.colors;
    for (let k = 0; k < c.length; k += 3) {
      let to: Color | null = null;
      if (asphalt.some((a) => near(c, k, a))) to = top;
      else if (near(c, k, COL.line)) to = line;
      else if (near(c, k, COL.dash)) to = dash;
      if (to) {
        c[k] = to.r;
        c[k + 1] = to.g;
        c[k + 2] = to.b;
      }
    }
  };
}

/** Earth parts of the track (bank, tunnel hill) take the landscape's colour. */
function landRemap(md: MeshData, theme: ThemeDef) {
  const pairs: [Color, Color][] = [
    [COL.berm, new Color(theme.grass[1])],
    [COL.hill, new Color(theme.grass[0])],
  ];
  const c = md.colors;
  for (let k = 0; k < c.length; k += 3) {
    for (const [from, to] of pairs) {
      if (Math.abs(c[k] - from.r) + Math.abs(c[k + 1] - from.g) + Math.abs(c[k + 2] - from.b) < 2e-3) {
        c[k] = to.r;
        c[k + 1] = to.g;
        c[k + 2] = to.b;
      }
    }
  }
}
