import { Color, Matrix4, Vector3 } from 'three';
import { DECK_T, LEVEL_H, ROAD_W, TILE } from '../core/constants';
import { MeshData, PathFn, flatPath, sweepRoad, sweepStrip } from './mesh';

/**
 * Track pieces ("tiles"). Every piece describes, in its own local frame:
 *  - its footprint on the grid and its two connectors (entry / exit),
 *  - the driving line used by the AI (and for checkpoints),
 *  - its 3D geometry + physics surfaces,
 *  - how the terrain underneath behaves.
 *
 * Local frame: origin = centre of the footprint at the piece's base height,
 * x = east, z = south, y = up. A piece with rotation 0 is entered from the
 * south (connector 0) and left at the north (connector 1) unless stated.
 *
 * To add a new piece: add an entry to PIECES below. Nothing else is required;
 * the editor palette, validation, AI and physics pick it up automatically.
 */

export type Support = 'ground' | 'pillars' | 'dig-water' | 'dig-chasm';

/** Extra information the builder gives a piece while it builds its geometry. */
export interface BuildContext {
  /** False when a pillar at local (x, z) would stand on a road passing underneath. */
  pillarClear(x: number, z: number): boolean;
}

export interface Connector {
  /** Footprint cell offset (unrotated). */
  cell: [number, number];
  /** Side of that cell: 0 N, 1 E, 2 S, 3 W (unrotated). */
  side: number;
  /** Logical height in levels relative to the piece elevation. */
  h: number;
}

export interface PieceAI {
  /** Car must be at least this fast when entering (m/s). */
  minSpeed?: number;
  /** Maximum speed on this piece (m/s). */
  maxSpeed?: number;
  /** This piece launches the car (kicker). */
  kicker?: boolean;
  /** No road here: the car flies over. */
  gap?: boolean;
  /** Narrow line to follow exactly (e.g. a slalom): the AI steers precisely here. */
  tight?: boolean;
  /** Lateral offset target for lanes (handled in the path itself). */
}

export interface PieceDef {
  id: string;
  name: string;
  /** Category for the editor palette. */
  group: 'road' | 'stunt' | 'height';
  /** Footprint size in cells: [x, z]. */
  size: [number, number];
  connectors: [Connector, Connector];
  support: Support;
  /** Terrain height (relative to base) under a ground piece at local (x, z). */
  groundY?: (x: number, z: number) => number;
  /** AI driving line from connector 0 to connector 1 (local). */
  aiPath: PathFn;
  /** Polyline (local xz) for the 2D editor map. */
  mapPath: PathFn;
  ai?: PieceAI;
  /** Pieces that can be a respawn point. */
  safe: boolean;
  build(vis: MeshData, solid: MeshData, ctx?: BuildContext): void;
  isStart?: boolean;
  /**
   * Plain road that may cross another road in the same cell: a raised piece
   * (support 'pillars') can pass over a lower crossable piece when it is at
   * least one level higher.
   */
  crossable?: boolean;
  /** Short hint shown in the editor. */
  hint: string;
}

// ---------------------------------------------------------------- palette
export const COL = {
  asphalt: new Color('#6a7184'),
  asphaltDark: new Color('#5f6578'),
  line: new Color('#f7f3ea'),
  dash: new Color('#f6d68b'),
  curbA: new Color('#ef8a80'),
  curbB: new Color('#fbf3e6'),
  concrete: new Color('#d9d1c5'),
  concreteDark: new Color('#bfb6a8'),
  rail: new Color('#9fc9e3'),
  railStunt: new Color('#f4a6b8'),
  pillar: new Color('#e2dacd'),
  gate: new Color('#f3a27a'),
  gateDark: new Color('#2f3245'),
  lip: new Color('#ffd27a'),
  lipDark: new Color('#3a3d4f'),
  /** earth under a banked curve and on a tunnel: recoloured to the landscape */
  berm: new Color('#9fcf8c'),
  hill: new Color('#8fc77f'),
};

const H = TILE / 2;
const HW = ROAD_W / 2;

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Straight centre line from south edge to north edge with height profile. */
const straightPath = (height: (u: number) => number = () => 0, x = 0) =>
  flatPath((u) => v3(x, height(u), H - u * TILE));

const asphaltTop = () => COL.asphalt;

function edgeLines(vis: MeshData, path: PathFn, samples: number, halfW = HW) {
  sweepStrip(vis, path, samples, () => -halfW + 0.4, () => -halfW + 0.75, () => COL.line);
  sweepStrip(vis, path, samples, () => halfW - 0.75, () => halfW - 0.4, () => COL.line);
}

function centerDashes(vis: MeshData, path: PathFn, samples: number) {
  // five dashes per piece, whatever the number of samples (a multiple of 10)
  sweepStrip(vis, path, samples, () => -0.15, () => 0.15, (u) => (Math.floor(u * 10) % 2 === 0 ? COL.dash : null));
}

function curbs(vis: MeshData, path: PathFn, samples: number, side: number) {
  const a = side < 0 ? -HW : HW - 0.9;
  const b = side < 0 ? -HW + 0.9 : HW;
  sweepStrip(vis, path, samples, () => a, () => b, (_u, i) => (i % 2 === 0 ? COL.curbA : COL.curbB), 0.04);
}

function standardRoad(vis: MeshData, solid: MeshData, path: PathFn, samples: number, opts: { rails?: boolean; dashes?: boolean } = {}) {
  sweepRoad(vis, solid, path, {
    samples,
    left: () => -HW,
    right: () => HW,
    thickness: DECK_T,
    topColor: asphaltTop,
    sideColor: COL.concrete,
    rails: opts.rails ? { height: 0.9, width: 0.35, color: COL.rail, left: true, right: true } : undefined,
  });
  edgeLines(vis, path, samples);
  if (opts.dashes !== false) centerDashes(vis, path, samples % 10 === 0 ? samples : 10);
}

/**
 * Pillars under a path at the given parameters, reaching deep into the ground.
 * Where a road passes underneath, the pillars move along the deck to either
 * side of it (or are left out).
 */
function pillars(vis: MeshData, solid: MeshData, path: PathFn, us: number[], twin = true, ctx?: BuildContext) {
  const xs = twin ? [-HW + 1.2, HW - 1.2] : [0];
  const clearAt = (u: number) => !ctx || xs.every((x) => {
    const p = path(u).p;
    return ctx.pillarClear(p.x + x, p.z);
  });
  const spots: number[] = [];
  for (const u of us) {
    if (clearAt(u)) spots.push(u);
    else for (const alt of [u - 0.3, u + 0.3]) if (alt >= 0 && alt <= 1 && clearAt(alt)) spots.push(alt);
  }
  for (const u of spots) {
    const p = path(u).p;
    const top = p.y - DECK_T;
    const bottom = -40;
    const h = top - bottom;
    for (const x of xs) {
      const m = new Matrix4().makeTranslation(p.x + x, bottom + h / 2, p.z);
      vis.addBox(m, 1.1, h, 1.1, COL.pillar);
      solid.addBox(m, 1.1, h, 1.1, COL.pillar);
    }
    if (twin) {
      const m = new Matrix4().makeTranslation(p.x, top - 0.4, p.z);
      vis.addBox(m, ROAD_W - 1, 0.8, 1.2, COL.concreteDark);
    }
  }
}

// ---------------------------------------------------------------- straight
const straight: PieceDef = {
  id: 'straight',
  crossable: true,
  name: 'Straight',
  group: 'road',
  size: [1, 1],
  connectors: [
    { cell: [0, 0], side: 2, h: 0 },
    { cell: [0, 0], side: 0, h: 0 },
  ],
  support: 'ground',
  aiPath: straightPath(),
  mapPath: straightPath(),
  safe: true,
  hint: 'Straight road',
  build(vis, solid) {
    standardRoad(vis, solid, straightPath(), 6);
  },
};

// ---------------------------------------------------------------- chicane
// Two concrete blocks, one on each side, that you have to slalom round. They
// are solid: hitting one at speed is a crash.
const CHI_A = 1.3; // sideways swing of the driving line (gentle enough for keyboard / touch steering)
const CHI_BLOCK = { len: 1.8, h: 1.2, gap: 0.8 }; // a car (1.9 m wide) cannot pass straight through
/** Block centre (local): the first block sits on the left, the second on the right. */
export const CHICANE_BLOCKS = [
  { x: -(HW + CHI_BLOCK.gap) / 2, z: H / 2, w: HW - CHI_BLOCK.gap },
  { x: (HW + CHI_BLOCK.gap) / 2, z: -H / 2, w: HW - CHI_BLOCK.gap },
];
const chicanePath: PathFn = (u) => ({ p: v3(CHI_A * Math.sin(u * Math.PI * 2), 0, H - u * TILE), up: v3(0, 1, 0) });
const chicane: PieceDef = {
  ...straight,
  id: 'chicane',
  crossable: false,
  name: 'Chicane',
  group: 'road',
  aiPath: chicanePath,
  ai: { tight: true },
  safe: false,
  hint: 'Two concrete blocks to slalom round. Hit one and you crash!',
  build(vis, solid) {
    standardRoad(vis, solid, straightPath(), 6, { dashes: false });
    for (const b of CHICANE_BLOCKS) {
      const m = new Matrix4().makeTranslation(b.x, CHI_BLOCK.h / 2, b.z);
      vis.addBox(m, b.w, CHI_BLOCK.h, CHI_BLOCK.len, COL.concrete);
      solid.addBox(m, b.w, CHI_BLOCK.h, CHI_BLOCK.len, COL.concrete);
      // red and white warning stripes on both faces
      const n = 5;
      for (let k = 0; k < n; k++) {
        if (k % 2) continue;
        const x = b.x - b.w / 2 + (b.w / n) * (k + 0.5);
        for (const zf of [-1, 1]) {
          const ms = new Matrix4().makeTranslation(x, CHI_BLOCK.h * 0.6, b.z + zf * (CHI_BLOCK.len / 2 + 0.01));
          vis.addBox(ms, b.w / n, CHI_BLOCK.h * 0.5, 0.02, COL.curbA);
        }
      }
      vis.addBox(new Matrix4().makeTranslation(b.x, CHI_BLOCK.h + 0.01, b.z), b.w, 0.02, CHI_BLOCK.len, COL.concreteDark);
    }
  },
};

// ---------------------------------------------------------------- start
const start: PieceDef = {
  ...straight,
  id: 'start',
  name: 'Start / Finish',
  isStart: true,
  hint: 'Start and finish line. Exactly one per circuit. Cars drive in the arrow direction.',
  build(vis, solid) {
    const path = straightPath();
    standardRoad(vis, solid, path, 6, { dashes: false });
    // checkered finish line at the entry edge
    const rows = 2, cols = 10;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x0 = -HW + (c * ROAD_W) / cols, x1 = x0 + ROAD_W / cols;
        const z0 = H - 0.2 - r * 1.0, z1 = z0 - 1.0;
        const col = (r + c) % 2 === 0 ? COL.line : COL.gateDark;
        vis.addQuadPts(v3(x0, 0.04, z0), v3(x1, 0.04, z0), v3(x1, 0.04, z1), v3(x0, 0.04, z1), col);
      }
    // grid boxes
    for (const x of [-2.6, 2.6]) {
      const z = 9;
      vis.addQuadPts(v3(x - 1.3, 0.035, z + 2.6), v3(x + 1.3, 0.035, z + 2.6), v3(x + 1.3, 0.035, z + 2.3), v3(x - 1.3, 0.035, z + 2.3), COL.line);
    }
    // gate
    const gz = H - 1.2;
    for (const x of [-HW - 1.0, HW + 1.0]) {
      const m = new Matrix4().makeTranslation(x, 3.5, gz);
      vis.addBox(m, 0.8, 7, 0.8, COL.gate);
      solid.addBox(m, 0.8, 7, 0.8, COL.gate);
    }
    const n = 12;
    for (let c = 0; c < n; c++) {
      const w = (ROAD_W + 2.8) / n;
      const x = -HW - 1.4 + w * (c + 0.5);
      for (let r = 0; r < 2; r++) {
        const m = new Matrix4().makeTranslation(x, 6.2 + r * 0.6, gz);
        vis.addBox(m, w, 0.6, 0.5, (c + r) % 2 === 0 ? COL.line : COL.gateDark);
      }
    }
  },
};

// ---------------------------------------------------------------- curves
function arcPath(cx: number, cz: number, R: number): PathFn {
  return flatPath((u) => {
    const a = (u * Math.PI) / 2;
    return v3(cx - R * Math.cos(a), 0, cz - R * Math.sin(a));
  });
}

const curvePath = arcPath(H, H, H);
const curve: PieceDef = {
  id: 'curve',
  crossable: true,
  name: 'Sharp curve',
  group: 'road',
  size: [1, 1],
  connectors: [
    { cell: [0, 0], side: 2, h: 0 },
    { cell: [0, 0], side: 1, h: 0 },
  ],
  support: 'ground',
  aiPath: curvePath,
  mapPath: curvePath,
  safe: true,
  hint: 'Tight 90 degree corner. Tap again to rotate.',
  build(vis, solid) {
    standardRoad(vis, solid, curvePath, 12);
    curbs(vis, curvePath, 12, 1);
    curbs(vis, curvePath, 12, -1);
  },
};

const wideR = TILE * 1.5;
const curve2Path = arcPath(TILE, TILE, wideR);
const curve2: PieceDef = {
  id: 'curve2',
  crossable: true,
  name: 'Wide curve',
  group: 'road',
  size: [2, 2],
  connectors: [
    { cell: [0, 1], side: 2, h: 0 },
    { cell: [1, 0], side: 1, h: 0 },
  ],
  support: 'ground',
  aiPath: curve2Path,
  mapPath: curve2Path,
  safe: true,
  hint: 'Fast sweeping corner, 2x2 tiles.',
  build(vis, solid) {
    standardRoad(vis, solid, curve2Path, 28);
    curbs(vis, curve2Path, 28, 1);
  },
};

// ---------------------------------------------------------------- banked curve
// The wide curve, tilted towards the inside (up to 28 degrees), on an
// earth bank. Banking lets you corner much faster. It eases in and out so
// both ends are flat.
const BANK = (28 * Math.PI) / 180;
const bankAngle = (u: number) => BANK * smooth(Math.max(0, Math.min(1, Math.min(u, 1 - u) / 0.3)));
const bankPath: PathFn = (u) => {
  const a = (u * Math.PI) / 2;
  const cx = TILE, cz = TILE;
  const p = v3(cx - wideR * Math.cos(a), 0, cz - wideR * Math.sin(a));
  const inward = v3(cx - p.x, 0, cz - p.z).normalize();
  const th = bankAngle(u);
  p.y = HW * Math.sin(th); // the inner edge stays at ground level
  return { p, up: v3(0, Math.cos(th), 0).addScaledVector(inward, Math.sin(th)).normalize() };
};
const bank: PieceDef = {
  ...curve2,
  id: 'bank',
  crossable: false,
  name: 'Banked curve',
  aiPath: bankPath,
  hint: 'Wide curve tilted inwards: take it much faster than a flat one. 2x2 tiles.',
  build(vis, solid) {
    sweepRoad(vis, solid, bankPath, {
      samples: 32,
      left: () => -HW,
      right: () => HW,
      thickness: 6,
      topColor: asphaltTop,
      sideColor: COL.berm,
      rails: { height: 0.9, width: 0.35, color: COL.rail, left: true, right: false, from: 0.15, to: 0.85 },
    });
    edgeLines(vis, bankPath, 32);
    centerDashes(vis, bankPath, 30);
  },
};

// ---------------------------------------------------------------- tunnel
const TUN_H = 6.5;
const tunnel: PieceDef = {
  ...straight,
  id: 'tunnel',
  crossable: false,
  name: 'Tunnel',
  hint: 'Straight road through a tunnel under a grassy hill.',
  build(vis, solid) {
    standardRoad(vis, solid, straightPath(), 6);
    const wall = new Color('#d9d1c5'), dark = new Color('#7d7f8f'), hill = COL.hill;
    for (const sx of [-1, 1]) {
      const m = new Matrix4().makeTranslation(sx * (HW + 0.6), TUN_H / 2, 0);
      vis.addBox(m, 1.2, TUN_H, TILE, dark);
      solid.addBox(m, 1.2, TUN_H, TILE, dark);
    }
    const roof = new Matrix4().makeTranslation(0, TUN_H + 0.4, 0);
    vis.addBox(roof, ROAD_W + 2.4, 0.8, TILE, dark);
    solid.addBox(roof, ROAD_W + 2.4, 0.8, TILE, dark);
    // portals
    for (const z of [H - 0.6, -H + 0.6]) {
      vis.addBox(new Matrix4().makeTranslation(0, TUN_H + 1.1, z), ROAD_W + 4, 2.2, 1.2, wall);
      for (const sx of [-1, 1]) vis.addBox(new Matrix4().makeTranslation(sx * (HW + 1.6), TUN_H / 2, z), 1.4, TUN_H, 1.2, wall);
    }
    // the hill on top (visual): a low stepped mound
    for (let k = 0; k < 3; k++) {
      const w = ROAD_W + 10 - k * 4, hh = 1.6;
      vis.addBox(new Matrix4().makeTranslation(0, TUN_H + 0.8 + hh / 2 + k * hh, 0), w, hh, TILE - 2.4 - k * 3, hill);
    }
  },
};

// ---------------------------------------------------------------- half-pipe
// A U-shaped channel: flat in the middle, the sides curve up to 4 m. The
// walls grow in over the first and last few metres so the ends meet normal road.
const HP_FLAT = 3, HP_WALL = 5, HP_TOP = 4;
function halfpipeProfile(x: number, f: number) {
  const ax = Math.abs(x);
  if (ax <= HP_FLAT) return 0;
  const t = Math.min(1, (ax - HP_FLAT) / HP_WALL);
  return f * HP_TOP * (1 - Math.cos((t * Math.PI) / 2));
}
const halfpipe: PieceDef = {
  ...straight,
  id: 'halfpipe',
  crossable: false,
  name: 'Half-pipe',
  hint: 'U-shaped channel: ride up the walls if you like.',
  build(vis, solid) {
    const nz = 24, nx = 16;
    const xs: number[] = [];
    for (let k = 0; k <= nx; k++) xs.push(-(HP_FLAT + HP_WALL) + ((HP_FLAT + HP_WALL) * 2 * k) / nx);
    const wallF = (z: number) => smooth(Math.min(1, (H - Math.abs(z)) / 5));
    const top = asphaltTop(), side = new Color('#f4a6b8');
    for (let iz = 0; iz < nz; iz++) {
      const z0 = H - (iz * TILE) / nz, z1 = H - ((iz + 1) * TILE) / nz;
      const f0 = wallF(z0), f1 = wallF(z1);
      for (let ix = 0; ix < nx; ix++) {
        const xa = xs[ix], xb = xs[ix + 1];
        const a = v3(xa, halfpipeProfile(xa, f0), z0), b = v3(xb, halfpipeProfile(xb, f0), z0);
        const c = v3(xb, halfpipeProfile(xb, f1), z1), d = v3(xa, halfpipeProfile(xa, f1), z1);
        const col = Math.abs((xa + xb) / 2) > HP_FLAT + 0.2 ? side : top;
        vis.addQuadPts(a, b, c, d, col);
        solid.addQuadPts(a, b, c, d, col);
      }
      // outer faces down to the ground
      for (const sx of [-1, 1]) {
        const x = sx * (HP_FLAT + HP_WALL);
        const h0 = halfpipeProfile(x, f0), h1 = halfpipeProfile(x, f1);
        const p0 = v3(x, h0, z0), p1 = v3(x, h1, z1), q1 = v3(x, -DECK_T, z1), q0 = v3(x, -DECK_T, z0);
        if (sx > 0) vis.addQuadPts(p0, q0, q1, p1, COL.concrete);
        else vis.addQuadPts(p0, p1, q1, q0, COL.concrete);
      }
    }
    edgeLines(vis, straightPath(), 6, HP_FLAT);
    centerDashes(vis, straightPath(), 10);
  },
};

// ---------------------------------------------------------------- slopes
// Two parabolas (constant curvature): the gentlest possible crest and dip for
// one level of climb over one tile (a third less sharp than a smoothstep), so
// the car stays on the road longer over the top.
const slopeH = (u: number) => LEVEL_H * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
const slopePath = straightPath(slopeH);
const slope: PieceDef = {
  id: 'slope',
  crossable: true,
  name: 'Hill (up 1)',
  group: 'height',
  size: [1, 1],
  connectors: [
    { cell: [0, 0], side: 2, h: 0 },
    { cell: [0, 0], side: 0, h: 1 },
  ],
  support: 'ground',
  groundY: (_x, z) => slopeH((H - z) / TILE),
  aiPath: slopePath,
  mapPath: slopePath,
  safe: true,
  hint: 'Road climbs one level on a grassy slope. Rotate to go down.',
  build(vis, solid) {
    standardRoad(vis, solid, slopePath, 20);
  },
};

const ramp: PieceDef = {
  ...slope,
  id: 'ramp',
  name: 'Ramp on pillars',
  support: 'pillars',
  // (for a piece on pillars groundY is the deck height: keeps the ground just below it)
  hint: 'Raised road climbing one level, on pillars.',
  build(vis, solid, ctx) {
    sweepRoad(vis, solid, slopePath, {
      samples: 20,
      left: () => -HW,
      right: () => HW,
      thickness: DECK_T,
      topColor: asphaltTop,
      sideColor: COL.concrete,
      rails: { height: 0.9, width: 0.35, color: COL.rail, left: true, right: true },
    });
    edgeLines(vis, slopePath, 20);
    centerDashes(vis, slopePath, 20);
    pillars(vis, solid, slopePath, [0.5, 1], true, ctx);
  },
};

const elevated: PieceDef = {
  ...straight,
  id: 'elevated',
  name: 'Raised road',
  group: 'height',
  support: 'pillars',
  hint: 'Straight road on pillars. Raise its level with the height tool.',
  build(vis, solid, ctx) {
    const p = straightPath();
    standardRoad(vis, solid, p, 6, { rails: true });
    pillars(vis, solid, p, [0.5], true, ctx);
  },
};

const bridge: PieceDef = {
  ...straight,
  id: 'bridge',
  crossable: false,
  name: 'Bridge',
  group: 'height',
  support: 'dig-water',
  safe: false,
  hint: 'Road bridge over a river.',
  build(vis, solid) {
    const p = straightPath();
    standardRoad(vis, solid, p, 6, { rails: true });
    // arch girders under the deck
    for (const x of [-HW + 0.6, HW - 0.6]) {
      const n = 12;
      for (let k = 0; k < n; k++) {
        const z0 = H - (k * TILE) / n, z1 = H - ((k + 1) * TILE) / n;
        const a0 = Math.sin((k / n) * Math.PI) * 3, a1 = Math.sin(((k + 1) / n) * Math.PI) * 3;
        const y0 = -DECK_T - 3.2 + a0, y1 = -DECK_T - 3.2 + a1;
        vis.addQuadPts(v3(x, y0, z0), v3(x, y1, z1), v3(x, -DECK_T, z1), v3(x, -DECK_T, z0), COL.concreteDark);
        vis.addQuadPts(v3(x, -DECK_T, z0), v3(x, -DECK_T, z1), v3(x, y1, z1), v3(x, y0, z0), COL.concreteDark);
      }
    }
    for (const z of [H - 0.5, -H + 0.5]) {
      const m = new Matrix4().makeTranslation(0, -DECK_T - 4, z);
      vis.addBox(m, ROAD_W, 8, 1, COL.concrete);
    }
  },
};

// ---------------------------------------------------------------- loop
// A "clothoid-like" loop: the curve tightens gradually from a wide radius at
// the bottom (gentle on the car) to a tight one at the top. The lane drifts sideways so the exit passes beside the entry.
const LOOP_RB = 18; // radius where the loop starts and ends (gentle)
const LOOP_RT = 6.5; // radius at the top
// The lane enters 3 m left of the centre line and leaves 3 m right of it, so
// the exit passes beside the entry. (The driving aid steers the player in.)
const LANE_IN = -3;
const LANE_OUT = 3;
const LANE_HW = 2.5;
const loopTable = (() => {
  const N = 2000;
  const rows: { s: number; a: number; y: number; phi: number }[] = [];
  let a = 0, y = 0, s = 0;
  for (let k = 0; k <= N; k++) {
    const phi = (k / N) * Math.PI * 2;
    rows.push({ s, a, y, phi });
    const c = (1 + Math.cos(phi)) / 2;
    const R = LOOP_RT + (LOOP_RB - LOOP_RT) * c * c;
    const dphi = (Math.PI * 2) / N;
    const pm = phi + dphi / 2;
    a += R * Math.cos(pm) * dphi;
    y += R * Math.sin(pm) * dphi;
    s += R * dphi;
  }
  return rows;
})();
const LOOP_ADV = loopTable[loopTable.length - 1].a; // forward displacement of the exit
const LOOP_CIRC = loopTable[loopTable.length - 1].s;
const LOOP_Z0 = LOOP_ADV / 2; // local z where the circle starts
const LOOP_IN = H - LOOP_Z0; // straight length before / after the circle
const loopLen = LOOP_IN * 2 + LOOP_CIRC;

function loopCircle(s: number) {
  let lo = 0, hi = loopTable.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (loopTable[m].s <= s) lo = m;
    else hi = m;
  }
  const A = loopTable[lo], B = loopTable[hi];
  const f = (s - A.s) / Math.max(1e-9, B.s - A.s);
  return { a: A.a + (B.a - A.a) * f, y: A.y + (B.y - A.y) * f, phi: A.phi + (B.phi - A.phi) * f };
}

/** The whole AI line / lane through the loop tile, edge to edge. */
const loopLane: PathFn = (u) => {
  const d = u * loopLen;
  if (d <= LOOP_IN) return { p: v3(LANE_IN, 0, H - d), up: v3(0, 1, 0) };
  if (d >= loopLen - LOOP_IN) return { p: v3(LANE_OUT, 0, -LOOP_Z0 - (d - (loopLen - LOOP_IN))), up: v3(0, 1, 0) };
  const c = loopCircle(d - LOOP_IN);
  const x = LANE_IN + ((LANE_OUT - LANE_IN) * c.phi) / (2 * Math.PI);
  return {
    p: v3(x, c.y, LOOP_Z0 - c.a),
    up: v3(0, Math.cos(c.phi), Math.sin(c.phi)),
    rigid: true,
  };
};
const loopAI = loopLane;

const loop: PieceDef = {
  id: 'loop',
  name: 'Loop',
  group: 'stunt',
  size: [1, 1],
  connectors: [
    { cell: [0, 0], side: 2, h: 0 },
    { cell: [0, 0], side: 0, h: 0 },
  ],
  support: 'ground',
  aiPath: loopAI,
  mapPath: straightPath(),
  ai: { minSpeed: 23, maxSpeed: 27 },
  safe: false,
  hint: 'Full vertical loop. Enter at speed (85+ km/h) or you will fall off!',
  build(vis, solid) {
    const zIn = LOOP_Z0 + 0.01;
    // full-width deck narrowing into the lane, with gentle guide rails
    const inPath = flatPath((u) => v3(0, 0, lerp(H, zIn, u)));
    const outPath = flatPath((u) => v3(0, 0, lerp(-zIn, -H, u)));
    sweepRoad(vis, solid, inPath, {
      samples: 8,
      left: (u) => lerp(-HW, LANE_IN - LANE_HW, u),
      right: (u) => lerp(HW, LANE_IN + LANE_HW, u),
      thickness: DECK_T,
      topColor: asphaltTop,
      sideColor: COL.concrete,
      rails: { height: 0.8, width: 0.3, color: COL.railStunt, left: true, right: true, from: 0.3 },
    });
    sweepRoad(vis, solid, outPath, {
      samples: 8,
      left: (u) => lerp(LANE_OUT - LANE_HW, -HW, u),
      right: (u) => lerp(LANE_OUT + LANE_HW, HW, u),
      thickness: DECK_T,
      topColor: asphaltTop,
      sideColor: COL.concrete,
    });
    edgeLines(vis, flatPath((u) => v3(0, 0, lerp(H, H - 3, u))), 1);
    edgeLines(vis, flatPath((u) => v3(0, 0, lerp(-H + 3, -H, u))), 1);
    // the loop itself (circle part only)
    const u0 = LOOP_IN / loopLen, u1 = 1 - u0;
    const circ: PathFn = (u) => loopLane(lerp(u0, u1, u));
    const n = 110;
    sweepRoad(vis, solid, circ, {
      samples: n,
      left: () => -LANE_HW,
      right: () => LANE_HW,
      thickness: 0.5,
      topColor: () => COL.asphaltDark,
      sideColor: COL.railStunt,
      rails: { height: 0.8, width: 0.3, color: COL.railStunt, left: true, right: true, from: 0.04, to: 0.96 },
    });
    sweepStrip(vis, circ, n, () => -LANE_HW + 0.35, () => -LANE_HW + 0.65, () => COL.line);
    sweepStrip(vis, circ, n, () => LANE_HW - 0.65, () => LANE_HW - 0.35, () => COL.line);
    // support frame
    // the crossbar must clear the deck at the top (deck spans top .. top + 0.5)
    const top = loopTable[(loopTable.length - 1) / 2].y;
    const frameY = top + 1.0;
    for (const x of [LANE_IN - LANE_HW - 0.9, LANE_OUT + LANE_HW + 0.9]) {
      for (const z of [-6, 6]) {
        const m = new Matrix4().makeTranslation(x, (frameY + 0.3) / 2, z);
        vis.addBox(m, 0.6, frameY + 0.3, 0.6, COL.pillar);
      }
      const m2 = new Matrix4().makeTranslation(x, frameY, 0);
      vis.addBox(m2, 0.6, 0.6, 12.6, COL.pillar);
    }
    const m3b = new Matrix4().makeTranslation((LANE_IN + LANE_OUT) / 2, frameY, 0);
    vis.addBox(m3b, LANE_OUT - LANE_IN + 2 * (LANE_HW + 0.9) + 0.6, 0.4, 0.6, COL.pillar);
  },
};

// ---------------------------------------------------------------- corkscrew
// The road rolls a full 360 degrees while moving the car one lane (tile)
// sideways. Its centre line always bends straight "up" relative to the road
// (like a helix), so the car can drive straight ahead and the road carries it
// round. Unlike a plain helix, the bend and the roll build up gradually over
// the first 14 m and ease out over the last 14 m: no sudden kick on entry and
// no hop on exit. Footprint 2x2.
const CORK_HW = 3.75;
const CORK_L = 78; // length of the rolling part (m)
const CORK_LR = 14; // easing length at each end (m)
const CORK_T0 = 0.08046; // full roll rate (torsion, 1/m)
const CORK_DS = 0.05;
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

interface CorkTable {
  p: Vector3[];
  n: Vector3[];
  /** forward (z) distance the rolling part covers */
  run: number;
}

/** First half of the curve (to the top), integrated with Frenet-Serret. */
function corkHalf(k0: number, t0: number, endOnly = false) {
  const p = v3(0, 0, 0), T = v3(0, 0, -1), N = v3(0, 1, 0);
  const ps = [p.clone()], ns = [N.clone()];
  const B = v3(0, 0, 0), T2 = v3(0, 0, 0), N2 = v3(0, 0, 0);
  const steps = Math.round(CORK_L / 2 / CORK_DS);
  for (let k = 0; k < steps; k++) {
    const r = smoother(Math.min(1, (k * CORK_DS) / CORK_LR));
    B.copy(T).cross(N);
    p.addScaledVector(T, CORK_DS);
    T2.copy(T).addScaledVector(N, k0 * r * CORK_DS);
    N2.copy(N).addScaledVector(T, -k0 * r * CORK_DS).addScaledVector(B, t0 * r * CORK_DS);
    T.copy(T2).normalize();
    N.copy(N2).addScaledVector(T, -N2.dot(T)).normalize();
    if (endOnly) continue;
    ps.push(p.clone());
    ns.push(N.clone());
  }
  if (endOnly) {
    ps.push(p.clone());
    ns.push(N.clone());
  }
  return { ps, ns };
}

const corkTables = new Map<number, CorkTable>();
function corkTable(mirror: number): CorkTable {
  const cached = corkTables.get(mirror);
  if (cached) return cached;
  if (mirror < 0) {
    // the left-hand corkscrew is the right-hand one mirrored (x -> -x)
    const r = corkTable(1);
    const t = { p: r.p.map((q) => v3(-q.x, q.y, q.z)), n: r.n.map((q) => v3(-q.x, q.y, q.z)), run: r.run };
    corkTables.set(mirror, t);
    return t;
  }
  // roll direction: the car must end up on the `mirror` side
  const t0 = corkHalf(0.0564, CORK_T0, true).ps[1].x * mirror > 0 ? CORK_T0 : -CORK_T0;
  // bend strength: chosen so the top is exactly half a tile to the side
  let lo = 0.05, hi = 0.064;
  for (let it = 0; it < 32; it++) {
    const mid = (lo + hi) / 2;
    const r = corkHalf(mid, t0, true).ps;
    if (Math.abs(r[r.length - 1].x) < H) lo = mid;
    else hi = mid;
  }
  const { ps, ns } = corkHalf((lo + hi) / 2, t0);
  const top = ps[ps.length - 1];
  // second half: the first half turned 180 degrees about the vertical through the top
  const p = [...ps], n = [...ns];
  for (let k = ps.length - 2; k >= 0; k--) {
    p.push(v3(2 * top.x - ps[k].x, ps[k].y, 2 * top.z - ps[k].z));
    n.push(v3(-ns[k].x, ns[k].y, -ns[k].z));
  }
  const run = -2 * top.z;
  const shift = v3(-mirror * H, 0, run / 2);
  for (const q of p) q.add(shift);
  const t = { p, n, run };
  corkTables.set(mirror, t);
  return t;
}

function corkHelix(mirror: number): PathFn {
  const tb = corkTable(mirror);
  const last = tb.p.length - 1;
  return (v) => {
    const f = Math.max(0, Math.min(1, v)) * last;
    const k = Math.min(last - 1, Math.floor(f));
    const a = f - k;
    return {
      p: tb.p[k].clone().lerp(tb.p[k + 1], a),
      up: tb.n[k].clone().lerp(tb.n[k + 1], a).normalize(),
      rigid: true,
    };
  };
}

function corkAIPath(mirror: number): PathFn {
  const helix = corkHelix(mirror);
  const tb = corkTable(mirror);
  const d0 = TILE - tb.run / 2; // short straight before and after
  const total = d0 * 2 + CORK_L;
  return (u) => {
    const d = u * total;
    if (d <= d0) return { p: v3(-mirror * H, 0, TILE - d), up: v3(0, 1, 0) };
    if (d >= total - d0) return { p: v3(mirror * H, 0, -tb.run / 2 - (d - (total - d0))), up: v3(0, 1, 0) };
    return helix((d - d0) / CORK_L);
  };
}

function makeCork(id: string, name: string, mirror: number): PieceDef {
  const helix = corkHelix(mirror);
  const ai = corkAIPath(mirror);
  const tb = corkTable(mirror);
  return {
    id,
    name,
    group: 'stunt',
    size: [2, 2],
    connectors: [
      { cell: [mirror > 0 ? 0 : 1, 1], side: 2, h: 0 },
      { cell: [mirror > 0 ? 1 : 0, 0], side: 0, h: 0 },
    ],
    support: 'ground',
    aiPath: ai,
    mapPath: flatPath((u) => {
      const p = ai(u).p;
      return v3(p.x, 0, p.z);
    }),
    ai: { minSpeed: 23, maxSpeed: 28 },
    safe: false,
    hint: 'The road rolls a full 360 degrees and moves you one lane over. Keep your speed up (85+ km/h)!',
    build(vis, solid) {
      const x0 = -mirror * H, x1 = mirror * H;
      const zr = tb.run / 2;
      for (const p of [flatPath((u) => v3(x0, 0, lerp(TILE, zr, u))), flatPath((u) => v3(x1, 0, lerp(-zr, -TILE, u)))]) {
        sweepRoad(vis, solid, p, { samples: 2, left: () => -HW, right: () => HW, thickness: DECK_T, topColor: asphaltTop, sideColor: COL.concrete });
        edgeLines(vis, p, 1);
      }
      // the road narrows to the stunt width while it is still almost flat
      const n = 180;
      const wAt = (u: number) => lerp(HW, CORK_HW, smooth(Math.min(1, (Math.min(u, 1 - u) * CORK_L) / (CORK_LR * 0.6))));
      sweepRoad(vis, solid, helix, {
        samples: n,
        left: (u) => -wAt(u),
        right: (u) => wAt(u),
        thickness: 0.5,
        topColor: () => COL.asphaltDark,
        sideColor: COL.railStunt,
        rails: { height: 0.8, width: 0.3, color: COL.railStunt, left: true, right: true, from: 0.08, to: 0.92 },
      });
      sweepStrip(vis, helix, n, (u) => -wAt(u) + 0.3, (u) => -wAt(u) + 0.6, () => COL.line);
      sweepStrip(vis, helix, n, (u) => wAt(u) - 0.6, (u) => wAt(u) - 0.3, () => COL.line);

      // Support gantry (visual only): portal frames whose posts are moved out
      // until they are clear of every part of the road below the beam.
      const band: Vector3[] = [];
      let maxY = 0;
      for (let k = 0; k < tb.p.length - 1; k += 4) {
        const T = tb.p[k + 1].clone().sub(tb.p[k]).normalize();
        const B = T.clone().cross(tb.n[k]).normalize();
        maxY = Math.max(maxY, tb.p[k].y);
        for (const o of [-CORK_HW - 0.6, 0, CORK_HW + 0.6]) band.push(tb.p[k].clone().addScaledVector(B, o));
      }
      const beamY = maxY + 1.4;
      const travel = v3(x1 - x0, 0, -tb.run).normalize();
      const side = v3(-travel.z, 0, travel.x);
      const yaw = Math.atan2(side.x, side.z);
      const clear = (c: Vector3) => band.every((b) => b.y > beamY || Math.hypot(b.x - c.x, b.z - c.z) > 1.0);
      const frames: { a: Vector3; b: Vector3 }[] = [];
      for (const sOff of [-9, 9]) {
        const q = helix(0.5 + sOff / CORK_L).p.clone().setY(0);
        const ends: Vector3[] = [];
        for (const sgn of [-1, 1]) {
          let d = 4;
          while (d < 20 && !clear(q.clone().addScaledVector(side, sgn * d))) d += 0.5;
          ends.push(q.clone().addScaledVector(side, sgn * (d + 0.4)));
        }
        if (ends.some((e) => Math.abs(e.x) > TILE - 0.5 || Math.abs(e.z) > TILE - 0.5)) continue;
        for (const e of ends) vis.addBox(new Matrix4().makeTranslation(e.x, beamY / 2, e.z), 0.6, beamY, 0.6, COL.pillar);
        const mid = ends[0].clone().add(ends[1]).multiplyScalar(0.5);
        vis.addBox(new Matrix4().makeRotationY(yaw).setPosition(mid.x, beamY, mid.z), 0.6, 0.6, ends[0].distanceTo(ends[1]) + 0.6, COL.pillar);
        frames.push({ a: ends[0], b: ends[1] });
      }
      if (frames.length === 2) {
        for (const key of ['a', 'b'] as const) {
          const p0 = frames[0][key], p1 = frames[1][key];
          const mid = p0.clone().add(p1).multiplyScalar(0.5);
          const m = new Matrix4().makeRotationY(Math.atan2(p1.x - p0.x, p1.z - p0.z)).setPosition(mid.x, beamY, mid.z);
          vis.addBox(m, 0.6, 0.6, p0.distanceTo(p1) + 0.6, COL.pillar);
        }
      }
    },
  };
}

const cork = makeCork('cork', 'Corkscrew (right)', 1);
const corkl = makeCork('corkl', 'Corkscrew (left)', -1);

// ---------------------------------------------------------------- jumps
const KICK_SLOPE = Math.tan((12 * Math.PI) / 180);
const KICK_A = KICK_SLOPE / (2 * H);
/** Height of the kicker at distance s (0..TILE) from its low end. */
export function kickerY(s: number) {
  if (s <= H) return KICK_A * s * s;
  return KICK_A * H * H + KICK_SLOPE * (s - H);
}
export const KICKER_LIP = kickerY(TILE);
export const KICKER_SLOPE = KICK_SLOPE;

const kickerPath = straightPath((u) => kickerY(u * TILE));
const kicker: PieceDef = {
  id: 'kicker',
  name: 'Jump ramp',
  group: 'stunt',
  size: [1, 1],
  connectors: [
    { cell: [0, 0], side: 2, h: 0 },
    { cell: [0, 0], side: 0, h: 0 },
  ],
  support: 'ground',
  groundY: (_x, z) => kickerY(H - z),
  aiPath: kickerPath,
  mapPath: kickerPath,
  ai: { kicker: true },
  safe: false,
  hint: 'Launch ramp. Put a gap after it and a second ramp (turned around) as landing.',
  build(vis, solid) {
    sweepRoad(vis, solid, kickerPath, {
      samples: 14,
      left: () => -HW,
      right: () => HW,
      thickness: DECK_T,
      topColor: asphaltTop,
      sideColor: COL.concrete,
    });
    edgeLines(vis, kickerPath, 14);
    // chevrons near the lip
    sweepStrip(vis, kickerPath, 14, () => -HW + 0.8, () => HW - 0.8, (u, i) => (u > 0.75 ? (i % 2 ? COL.lip : COL.lipDark) : null), 0.035);
  },
};

const gapPath = straightPath(() => KICKER_LIP);
const gapw: PieceDef = {
  id: 'gapw',
  name: 'Water gap',
  group: 'stunt',
  size: [1, 1],
  connectors: [
    { cell: [0, 0], side: 2, h: 0 },
    { cell: [0, 0], side: 0, h: 0 },
  ],
  support: 'dig-water',
  aiPath: gapPath,
  mapPath: straightPath(),
  ai: { gap: true },
  safe: false,
  hint: 'Water to jump over. Needs a jump ramp before and after.',
  build() {},
};

const gapc: PieceDef = {
  ...gapw,
  id: 'gapc',
  name: 'Chasm',
  support: 'dig-chasm',
  hint: 'A deep chasm to jump over. Needs a jump ramp before and after.',
};

// ---------------------------------------------------------------- registry
export const PIECES: Record<string, PieceDef> = Object.fromEntries(
  [start, straight, curve, curve2, bank, chicane, tunnel, halfpipe, slope, ramp, elevated, bridge, loop, cork, corkl, kicker, gapw, gapc].map((p) => [p.id, p]),
);

export const PALETTE_ORDER = ['start', 'straight', 'curve', 'curve2', 'bank', 'chicane', 'tunnel', 'halfpipe', 'slope', 'ramp', 'elevated', 'bridge', 'loop', 'cork', 'corkl', 'kicker', 'gapw', 'gapc'];

/** Road surfaces (dirt, ice) can be used on plain road pieces, not on stunts or the start. */
export function surfaceAllowed(def: PieceDef): boolean {
  return def.group !== 'stunt' && !def.isStart && !def.ai?.kicker && !def.ai?.gap;
}

export function getPiece(id: string): PieceDef {
  const p = PIECES[id];
  if (!p) throw new Error('Unknown piece ' + id);
  return p;
}
