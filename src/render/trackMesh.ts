import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshPhongMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { MARGIN, TILE, WATER_Y } from '../core/constants';
import { hashString, makeRng, valueNoise2 } from '../core/rng';
import type { BuiltTrack, Terrain } from '../track/builder';
import { cellKey } from '../track/layout';
import type { MeshData } from '../track/mesh';
import type { Quality } from './scene';
import { ThemeDef, buildingParts, getTheme, partGeometry, treeParts, Part, TreeKind } from '../track/themes';

const DEEP = new Color('#8f7f72');

export function meshFromData(md: MeshData, material: MeshLambertMaterial | MeshPhongMaterial): Mesh {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(md.positions), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(md.colors), 3));
  g.setIndex(md.vertexCount > 65535 ? new BufferAttribute(new Uint32Array(md.indices), 1) : new BufferAttribute(new Uint16Array(md.indices), 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return new Mesh(g, material);
}

function terrainMesh(t: Terrain, seed: number, th: ThemeDef): Mesh {
  const GRASS = th.grass.map((c) => new Color(c));
  const SAND = new Color(th.shore), ROCK = new Color(th.rock), DIRT = new Color(th.bed), HIGH = new Color(th.high);
  const n = t.nv;
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const noise = valueNoise2(seed + 3);
  const c = new Color();
  for (let b = 0; b < n; b++) {
    for (let a = 0; a < n; a++) {
      const k = b * n + a;
      const x = t.origin + a * t.step, z = t.origin + b * t.step;
      const y = t.heights[k];
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;
      // slope from neighbours
      const hx = t.heights[b * n + Math.min(n - 1, a + 1)] - t.heights[b * n + Math.max(0, a - 1)];
      const hz = t.heights[Math.min(n - 1, b + 1) * n + a] - t.heights[Math.max(0, b - 1) * n + a];
      const slope = Math.hypot(hx, hz) / (2 * t.step);
      const nn = noise(x / 40, z / 40);
      c.copy(GRASS[Math.floor((nn * 0.5 + 0.5) * 3.99)]);
      if (y > 12) c.lerp(HIGH, Math.min(1, (y - 12) / 20));
      if (slope > 0.75) c.lerp(ROCK, Math.min(1, (slope - 0.75) * 2));
      if (y < WATER_Y + 1.2) c.lerp(SAND, Math.min(1, (WATER_Y + 1.2 - y) / 1.2));
      if (y < WATER_Y - 1) c.copy(DIRT);
      if (y < -9) c.copy(DEEP);
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    }
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let q = 0;
  for (let b = 0; b < n - 1; b++) {
    for (let a = 0; a < n - 1; a++) {
      const i0 = b * n + a, i1 = i0 + 1, i2 = i0 + n, i3 = i2 + 1;
      idx[q++] = i0;
      idx[q++] = i2;
      idx[q++] = i1;
      idx[q++] = i1;
      idx[q++] = i2;
      idx[q++] = i3;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const m = new Mesh(g, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  m.receiveShadow = true;
  return m;
}

/** Far hills around the play area (visual only). */
function farLand(t: Terrain, seed: number, quality: Quality, th: ThemeDef): Mesh {
  const base = new Color(th.far), fade = new Color(th.farFade), peak = new Color(th.peak);
  const span = (t.nv - 1) * t.step;
  const cx = t.origin + span / 2, cz = cx;
  const R = 2600;
  const N = quality === 'high' ? 64 : 40;
  const noise = valueNoise2(seed + 11);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  const half = span / 2 - 4;
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const x = cx - R + (2 * R * i) / N, z = cz - R + (2 * R * j) / N;
      const d = Math.max(Math.abs(x - cx) - half, Math.abs(z - cz) - half);
      let y: number;
      if (d < 0) y = 8;
      else {
        const k = Math.min(1, d / 500);
        y = 18 + d * 0.06 + (noise(x / 380, z / 380) * 0.5 + 0.5) * 120 * k + noise(x / 90, z / 90) * 10 * k;
      }
      pos.push(x, y, z);
      c.copy(base).lerp(fade, Math.min(1, Math.max(0, d) / 1600));
      if (y > 110) c.lerp(peak, Math.min(1, (y - 110) / 40));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const i0 = j * (N + 1) + i, i1 = i0 + 1, i2 = i0 + N + 1, i3 = i2 + 1;
      // skip quads completely inside the play area
      const x = cx - R + (2 * R * (i + 0.5)) / N, z = cz - R + (2 * R * (j + 0.5)) / N;
      if (Math.abs(x - cx) < half - (2 * R) / N && Math.abs(z - cz) < half - (2 * R) / N) continue;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // tuck the inner edge below the main terrain
  return new Mesh(g, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

function waterMesh(built: BuiltTrack, th: ThemeDef): Mesh {
  const size = built.track.size;
  const pos: number[] = [];
  const idx: number[] = [];
  const lo = -MARGIN, hi = size + MARGIN;
  for (let j = lo; j < hi; j++) {
    for (let i = lo; i < hi; i++) {
      if (built.chasmCells.has(cellKey(i, j))) continue;
      const k = pos.length / 3;
      const x0 = i * TILE, z0 = j * TILE;
      pos.push(x0, WATER_Y, z0, x0 + TILE, WATER_Y, z0, x0 + TILE, WATER_Y, z0 + TILE, x0, WATER_Y, z0 + TILE);
      idx.push(k, k + 3, k + 2, k, k + 2, k + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new Mesh(
    g,
    new MeshPhongMaterial({ color: new Color(th.water), transparent: true, opacity: 0.82, shininess: 90, specular: new Color('#ffffff') }),
  );
  m.renderOrder = 1;
  return m;
}

function mergeColored(parts: [BufferGeometry, Color][]): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  for (const [g0, c] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      col.push(c.r, c.g, c.b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeVertexNormals();
  return g;
}

/** Bakes many shapes (each with its own colour) into one mesh: one draw call for all trees / buildings. */
class ShapeBatch {
  pos: number[] = [];
  col: number[] = [];
  add(g: BufferGeometry, c: Color) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.col.push(c.r, c.g, c.b);
    }
    g.dispose();
  }
  mesh(shadows: boolean): Mesh | null {
    if (!this.pos.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.computeVertexNormals();
    const m = new Mesh(g, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    m.castShadow = shadows;
    m.receiveShadow = shadows;
    return m;
  }
}

/** Builds all static visuals for a track. */
export function buildTrackVisuals(built: BuiltTrack, quality: Quality): Group {
  const group = new Group();
  const th = getTheme(built.track.theme);
  const seed = built.track.seed ?? hashString(built.track.id);
  const terrain = terrainMesh(built.terrain, seed, th);
  group.add(terrain);
  group.add(farLand(built.terrain, seed, quality, th));
  group.add(waterMesh(built, th));

  const road = meshFromData(built.road, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
  road.castShadow = true;
  road.receiveShadow = true;
  group.add(road);

  // trees and buildings (every one is solid, so all of them are drawn)
  const shadows = quality === 'high';
  const m = new Matrix4();
  const q = new Quaternion();
  const v = new Vector3();
  const yAxis = new Vector3(0, 1, 0);
  const tints = th.treeTints.map((c) => new Color(c));
  const colorCache = new Map<string, Color>();
  const colorOf = (s: string) => {
    let c = colorCache.get(s);
    if (!c) colorCache.set(s, (c = new Color(s)));
    return c;
  };
  const trees = new ShapeBatch();
  const parts = new Map<TreeKind, Part[]>();
  for (const t of built.scenery.trees) {
    if (!parts.has(t.kind)) parts.set(t.kind, treeParts(t.kind));
    q.setFromAxisAngle(yAxis, t.r);
    m.compose(v.set(t.x, t.y - 0.2, t.z), q, new Vector3(t.s, t.h, t.s));
    for (const part of parts.get(t.kind)!) trees.add(partGeometry(part, m), part.color === 'tint' ? tints[t.tint % tints.length] : colorOf(part.color));
  }
  const tm = trees.mesh(shadows);
  if (tm) group.add(tm);
  const houses = new ShapeBatch();
  for (const b of built.scenery.buildings) {
    q.setFromAxisAngle(yAxis, b.r);
    m.compose(v.set(b.x, b.y, b.z), q, new Vector3(1, 1, 1));
    for (const part of buildingParts(b.kind)) houses.add(partGeometry(part, m), colorOf(part.color));
  }
  const hm = houses.mesh(shadows);
  if (hm) group.add(hm);

  if (built.scenery.rocks.length) {
    const rg = new DodecahedronGeometry(1.3, 0);
    const rm = new InstancedMesh(rg, new MeshLambertMaterial({ color: new Color(th.rockColor), flatShading: true }), built.scenery.rocks.length);
    built.scenery.rocks.forEach((r, i) => {
      q.setFromAxisAngle(new Vector3(0.3, 1, 0.2).normalize(), r.r);
      m.compose(new Vector3(r.x, r.y, r.z), q, new Vector3(r.s, r.s * 0.7, r.s));
      rm.setMatrixAt(i, m);
    });
    rm.castShadow = shadows;
    group.add(rm);
  }
  return group;
}
