import { Color, Matrix4, Vector3 } from 'three';

/** Plain geometry container (no Three.js objects) so it can be used headless. */
export class MeshData {
  positions: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  get vertexCount() {
    return this.positions.length / 3;
  }

  addVertex(p: Vector3, c: Color): number {
    this.positions.push(p.x, p.y, p.z);
    this.colors.push(c.r, c.g, c.b);
    return this.positions.length / 3 - 1;
  }

  tri(a: number, b: number, c: number) {
    this.indices.push(a, b, c);
  }

  /** Quad a-b-c-d in counter-clockwise order (seen from the front). */
  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d);
  }

  addQuadPts(a: Vector3, b: Vector3, c: Vector3, d: Vector3, col: Color) {
    const i = this.addVertex(a, col);
    this.addVertex(b, col);
    this.addVertex(c, col);
    this.addVertex(d, col);
    this.quad(i, i + 1, i + 2, i + 3);
  }

  /** Axis aligned box transformed by matrix m (box spans -0.5..0.5 scaled by size). */
  addBox(m: Matrix4, sx: number, sy: number, sz: number, col: Color, skipBottom = true) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(m);
    const p = [
      v(-hx, -hy, -hz), v(hx, -hy, -hz), v(hx, hy, -hz), v(-hx, hy, -hz),
      v(-hx, -hy, hz), v(hx, -hy, hz), v(hx, hy, hz), v(-hx, hy, hz),
    ];
    const faces: [number, number, number, number][] = [
      [4, 5, 6, 7], // +z
      [1, 0, 3, 2], // -z
      [5, 1, 2, 6], // +x
      [0, 4, 7, 3], // -x
      [7, 6, 2, 3], // +y
    ];
    if (!skipBottom) faces.push([0, 1, 5, 4]);
    for (const f of faces) this.addQuadPts(p[f[0]], p[f[1]], p[f[2]], p[f[3]], col);
  }

  append(o: MeshData) {
    const base = this.vertexCount;
    this.positions.push(...o.positions);
    this.colors.push(...o.colors);
    for (const i of o.indices) this.indices.push(i + base);
  }

  transform(m: Matrix4) {
    const v = new Vector3();
    for (let i = 0; i < this.positions.length; i += 3) {
      v.set(this.positions[i], this.positions[i + 1], this.positions[i + 2]).applyMatrix4(m);
      this.positions[i] = v.x;
      this.positions[i + 1] = v.y;
      this.positions[i + 2] = v.z;
    }
  }
}

export interface PathPoint {
  p: Vector3;
  up: Vector3;
  /** Part of a loop/corkscrew: the AI line must not be shifted here. */
  rigid?: boolean;
}
export type PathFn = (u: number) => PathPoint;

/** Frame of a path at parameter u: position, tangent, up and right vectors. */
export function frameAt(path: PathFn, u: number) {
  const e = 1e-3;
  const a = path(Math.max(0, u - e)).p;
  const b = path(Math.min(1, u + e)).p;
  const pt = path(u);
  const t = b.clone().sub(a).normalize();
  const right = new Vector3().crossVectors(t, pt.up).normalize();
  const up = new Vector3().crossVectors(right, t).normalize();
  return { p: pt.p, t, up, right };
}

/** Builds a flat-ish up vector for paths that do not twist. */
export function flatPath(pos: (u: number) => Vector3): PathFn {
  return (u) => {
    const e = 1e-3;
    const a = pos(Math.max(0, u - e));
    const b = pos(Math.min(1, u + e));
    const t = b.sub(a).normalize();
    const right = new Vector3().crossVectors(t, new Vector3(0, 1, 0)).normalize();
    const up = new Vector3().crossVectors(right, t).normalize();
    return { p: pos(u), up };
  };
}

export interface SweepOpts {
  samples: number;
  left: (u: number) => number; // signed offset (negative = left)
  right: (u: number) => number;
  thickness: number;
  topColor: (u: number, i: number) => Color;
  sideColor: Color;
  rails?: { height: number; width: number; color: Color; left: boolean; right: boolean; from?: number; to?: number };
}

/**
 * Sweeps a road deck along a path. Adds visual geometry to `vis` and the same
 * solid surfaces (top, sides, bottom, rails) to `solid` for the physics collider.
 */
export function sweepRoad(vis: MeshData, solid: MeshData | null, path: PathFn, o: SweepOpts) {
  const n = o.samples;
  const frames = [] as ReturnType<typeof frameAt>[];
  for (let i = 0; i <= n; i++) frames.push(frameAt(path, i / n));
  const targets = solid ? [vis, solid] : [vis];
  const black = new Color(0, 0, 0);
  for (const md of targets) {
    const isVis = md === vis;
    // top surface
    const top: number[] = [];
    const bot: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const f = frames[i];
      const L = f.p.clone().addScaledVector(f.right, o.left(u));
      const R = f.p.clone().addScaledVector(f.right, o.right(u));
      const c = isVis ? o.topColor(u, i) : black;
      top.push(md.addVertex(L, c), md.addVertex(R, c));
    }
    for (let i = 0; i < n; i++) {
      const a = top[i * 2], b = top[i * 2 + 1], c = top[i * 2 + 3], d = top[i * 2 + 2];
      md.quad(a, b, c, d);
    }
    // sides + bottom
    const sc = isVis ? o.sideColor : black;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const f = frames[i];
      const L = f.p.clone().addScaledVector(f.right, o.left(u));
      const R = f.p.clone().addScaledVector(f.right, o.right(u));
      const Lb = L.clone().addScaledVector(f.up, -o.thickness);
      const Rb = R.clone().addScaledVector(f.up, -o.thickness);
      bot.push(md.addVertex(L, sc), md.addVertex(Lb, sc), md.addVertex(Rb, sc), md.addVertex(R, sc));
    }
    for (let i = 0; i < n; i++) {
      const a = i * 4, b = (i + 1) * 4;
      // left side (L, Lb)
      md.quad(bot[a], bot[b], bot[b + 1], bot[a + 1]);
      // bottom (Lb, Rb)
      md.quad(bot[a + 1], bot[b + 1], bot[b + 2], bot[a + 2]);
      // right side (Rb, R)
      md.quad(bot[a + 2], bot[b + 2], bot[b + 3], bot[a + 3]);
    }
    // rails
    if (o.rails) {
      const r = o.rails;
      const sides: number[] = [];
      if (r.left) sides.push(-1);
      if (r.right) sides.push(1);
      const rc = isVis ? r.color : black;
      for (const s of sides) {
        const ring: number[] = [];
        let count = 0;
        for (let i = 0; i <= n; i++) {
          const u = i / n;
          if (r.from !== undefined && u < r.from - 1e-9) continue;
          if (r.to !== undefined && u > r.to + 1e-9) continue;
          count++;
          const f = frames[i];
          const edge = s < 0 ? o.left(u) : o.right(u);
          const outer = f.p.clone().addScaledVector(f.right, edge);
          const inner = f.p.clone().addScaledVector(f.right, edge - s * r.width);
          const oTop = outer.clone().addScaledVector(f.up, r.height);
          const iTop = inner.clone().addScaledVector(f.up, r.height);
          ring.push(md.addVertex(inner, rc), md.addVertex(iTop, rc), md.addVertex(oTop, rc), md.addVertex(outer, rc));
        }
        for (let k = 0; k < count - 1; k++) {
          const a = k * 4, b = (k + 1) * 4;
          for (let e = 0; e < 3; e++) {
            if (s < 0) md.quad(ring[a + e], ring[b + e], ring[b + e + 1], ring[a + e + 1]);
            else md.quad(ring[a + e], ring[a + e + 1], ring[b + e + 1], ring[b + e]);
          }
        }
      }
    }
  }
}

/** Thin decal strip on top of a path (visual only). */
export function sweepStrip(
  vis: MeshData,
  path: PathFn,
  samples: number,
  from: (u: number) => number,
  to: (u: number) => number,
  color: (u: number, i: number) => Color | null,
  lift = 0.03,
) {
  for (let i = 0; i < samples; i++) {
    const u0 = i / samples, u1 = (i + 1) / samples;
    const c = color((u0 + u1) / 2, i);
    if (!c) continue;
    const f0 = frameAt(path, u0), f1 = frameAt(path, u1);
    const p = (f: ReturnType<typeof frameAt>, off: number) =>
      f.p.clone().addScaledVector(f.right, off).addScaledVector(f.up, lift);
    vis.addQuadPts(p(f0, from(u0)), p(f0, to(u0)), p(f1, to(u1)), p(f1, from(u1)), c);
  }
}
