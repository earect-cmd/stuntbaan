import { Matrix4, Vector3 } from 'three';
import { CHASM_BOTTOM, LEVEL_H, MARGIN, ROAD_W, SUB, TILE, WATER_BOTTOM, WATER_Y } from '../core/constants';
import { hashString, makeRng, valueNoise2 } from '../core/rng';
import { MeshData } from './mesh';
import { TrackData, terrainLevel } from './types';
import { Route, Validation, buildRoute, validate } from './route';
import { cellKey, levelRange } from './layout';
import type { BuildContext } from './pieces';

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
  /** s = size, h = height scale, r = rotation, tint = colour index */
  trees: { x: number; y: number; z: number; s: number; h: number; r: number; tint: number }[];
  rocks: { x: number; y: number; z: number; s: number; r: number }[];
}

export interface BuiltTrack {
  track: TrackData;
  validation: Validation;
  route: Route | null;
  terrain: Terrain;
  road: MeshData;
  solid: MeshData;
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
    vis.transform(P.matrix);
    sol.transform(P.matrix);
    road.append(vis);
    solid.append(sol);
  }

  // ---------------------------------------------------------- scenery
  // Always generated: trees and rocks are solid (physics), not just decoration.
  const scenery: Scenery = { trees: [], rocks: [] };
  {
    const rnd = makeRng(seed ^ 0x9e3779b9);
    const nearRoad = (i: number, j: number) => {
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (roadCells.has(cellKey(i + di, j + dj))) return true;
      return false;
    };
    const lo = -MARGIN, hi = size + MARGIN;
    const tries = 1400;
    for (let n = 0; n < tries; n++) {
      const x = (lo + rnd() * (hi - lo)) * TILE;
      const z = (lo + rnd() * (hi - lo)) * TILE;
      const i = Math.floor(x / TILE), j = Math.floor(z / TILE);
      if (nearRoad(i, j)) continue;
      const y = terrainHeightAt(terrain, x, z);
      if (y < WATER_Y + 0.6) continue;
      // cluster trees using noise
      const dens = noise2(x / 90, z / 90);
      const r = rnd();
      if (dens > 0.05 && r < 0.6) {
        const s = 0.8 + rnd() * 0.7;
        const tint = rnd() < 0.08 ? 4 : Math.floor(rnd() * 4);
        scenery.trees.push({ x, y, z, s, h: s * (0.9 + rnd() * 0.3), r: rnd() * Math.PI * 2, tint });
      }
      else if (r > 0.93) scenery.rocks.push({ x, y, z, s: 0.6 + rnd() * 1.6, r: rnd() * Math.PI * 2 });
    }
  }

  return { track, validation, route, terrain, road, solid, chasmCells, scenery };
}
