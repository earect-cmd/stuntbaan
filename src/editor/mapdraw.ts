import { ROAD_W, TILE } from '../core/constants';
import { Placement, place } from '../track/layout';
import { CHICANE_BLOCKS, PIECES } from '../track/pieces';
import { Vector3 } from 'three';
import { SURFACE_COLORS } from '../core/surfaces';
import { PlacedPiece, TrackData, piecesOf, terrainLevel } from '../track/types';

/**
 * Top-down 2D drawing of a track, shared by the editor, the palette icons and
 * the track-select thumbnails.
 */

export interface MapView {
  /** Screen position (px) of the grid origin (corner of cell 0,0). */
  ox: number;
  oy: number;
  /** Pixels per tile. */
  scale: number;
}

export interface MapOpts {
  grid?: boolean;
  /** Cells drawn as errors (red). */
  highlight?: [number, number][];
  /** Cells drawn as warnings (orange). */
  warn?: [number, number][];
  /** Ignore `view` and fit the track's bounding box into the canvas. */
  cropToTrack?: boolean;
  /** Write terrain levels into empty cells (terrain tool). */
  levels?: boolean;
}

const TERRAIN = ['#8fcde6', '#bfe3a6', '#a8d690', '#92c87e', '#b9c486', '#d2c592', '#dccfa6', '#e6dbbf', '#efe7d6', '#f6f1e6'];
const ASPHALT = '#6a7184';
const ASPHALT_DARK = '#3e4357';
const WATER = '#7cc4e4';
const CHASM = '#5a4636';

function terrainColor(avg: number): string {
  const k = Math.max(-1, Math.min(8, avg));
  const lo = Math.floor(k), f = k - lo;
  const a = TERRAIN[lo + 1], b = TERRAIN[Math.min(TERRAIN.length - 1, lo + 2)];
  return f < 0.01 ? a : mix(a, b, f);
}

function mix(a: string, b: string, f: number): string {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - f) + ((pb >> s) & 255) * f);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

export function safePlace(p: PlacedPiece): Placement | null {
  if (!PIECES[p.id]) return null;
  return place(p);
}

/** Bounding box of all piece cells (inclusive), or the whole grid when empty. */
export function trackBounds(track: TrackData): { i0: number; j0: number; i1: number; j1: number } {
  let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
  for (const p of piecesOf(track)) {
    const pl = safePlace(p);
    if (!pl) continue;
    for (const [i, j] of pl.cells) {
      i0 = Math.min(i0, i);
      j0 = Math.min(j0, j);
      i1 = Math.max(i1, i);
      j1 = Math.max(j1, j);
    }
  }
  if (!isFinite(i0)) return { i0: 0, j0: 0, i1: track.size - 1, j1: track.size - 1 };
  return { i0, j0, i1, j1 };
}

/** View that fits the cell box (inclusive, plus margin) into w x h pixels. */
export function fitView(box: { i0: number; j0: number; i1: number; j1: number }, w: number, h: number, margin = 1): MapView {
  const cw = box.i1 - box.i0 + 1 + margin * 2;
  const ch = box.j1 - box.j0 + 1 + margin * 2;
  const scale = Math.min(w / cw, h / ch);
  const ox = (w - cw * scale) / 2 - (box.i0 - margin) * scale;
  const oy = (h - ch * scale) / 2 - (box.j0 - margin) * scale;
  return { ox, oy, scale };
}

export function drawTrackMap(ctx: CanvasRenderingContext2D, track: TrackData, view: MapView, opts: MapOpts = {}): void {
  if (opts.cropToTrack) {
    const c = ctx.canvas;
    view = fitView(trackBounds(track), c.width, c.height, 1);
  }
  const { ox, oy, scale: s } = view;
  const N = track.size;
  // ---- terrain
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const l = [terrainLevel(track, i, j), terrainLevel(track, i + 1, j), terrainLevel(track, i, j + 1), terrainLevel(track, i + 1, j + 1)];
      const avg = (l[0] + l[1] + l[2] + l[3]) / 4;
      ctx.fillStyle = terrainColor(avg);
      ctx.fillRect(ox + i * s, oy + j * s, s + 0.6, s + 0.6);
    }
  }
  if (opts.grid && s >= 6) {
    ctx.strokeStyle = 'rgba(45,48,71,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k <= N; k++) {
      ctx.moveTo(ox + k * s, oy);
      ctx.lineTo(ox + k * s, oy + N * s);
      ctx.moveTo(ox, oy + k * s);
      ctx.lineTo(ox + N * s, oy + k * s);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(45,48,71,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(ox, oy, N * s, N * s);
  }
  if (opts.levels && s >= 18) {
    ctx.fillStyle = 'rgba(45,48,71,0.55)';
    ctx.font = `700 ${Math.round(s * 0.28)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const avg = (terrainLevel(track, i, j) + terrainLevel(track, i + 1, j) + terrainLevel(track, i, j + 1) + terrainLevel(track, i + 1, j + 1)) / 4;
        if (avg !== 0) ctx.fillText(avg % 1 === 0 ? String(avg) : avg.toFixed(1), ox + (i + 0.5) * s, oy + (j + 0.5) * s);
      }
  }

  // ---- pieces
  // lower roads first, so a raised road at a crossing is drawn on top
  const pls = piecesOf(track).map(safePlace).filter((p): p is Placement => !!p).sort((a, b) => a.piece.e - b.piece.e);
  for (const pl of pls) drawPieceGround(ctx, pl, view);
  for (const pl of pls) drawPiece(ctx, pl, view);

  // ---- issues
  const mark = (cells: [number, number][] | undefined, fill: string, stroke: string) => {
    if (!cells) return;
    for (const [i, j] of cells) {
      ctx.fillStyle = fill;
      ctx.fillRect(ox + i * s, oy + j * s, s, s);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(2, s * 0.06);
      ctx.strokeRect(ox + i * s + 1, oy + j * s + 1, s - 2, s - 2);
    }
  };
  mark(opts.warn, 'rgba(255,170,60,0.35)', '#f39c32');
  mark(opts.highlight, 'rgba(229,86,109,0.4)', '#e5566d');
}

function toScreen(view: MapView, x: number, z: number): [number, number] {
  return [view.ox + (x / TILE) * view.scale, view.oy + (z / TILE) * view.scale];
}

function pathPoints(pl: Placement, view: MapView, n: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    const p = pl.def.mapPath(k / n).p.clone().applyMatrix4(pl.matrix);
    pts.push(toScreen(view, p.x, p.z));
  }
  return pts;
}

function strokePath(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.beginPath();
  pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

/** Water / chasm fills under gap and bridge pieces. */
export function drawPieceGround(ctx: CanvasRenderingContext2D, pl: Placement, view: MapView) {
  const sup = pl.def.support;
  if (sup !== 'dig-water' && sup !== 'dig-chasm') return;
  const s = view.scale;
  ctx.fillStyle = sup === 'dig-water' ? WATER : CHASM;
  for (const [i, j] of pl.cells) {
    const inset = s * 0.12;
    ctx.fillRect(view.ox + i * s + inset * 0.2, view.oy + j * s + inset, s - inset * 0.4, s - inset * 2);
  }
}

/** Draws one placed piece (road, symbols, elevation badge). */
export function drawPiece(ctx: CanvasRenderingContext2D, pl: Placement, view: MapView, alpha = 1) {
  const s = view.scale;
  const def = pl.def;
  const id = def.id;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  const n = def.size[0] > 1 ? 32 : 16;
  const pts = pathPoints(pl, view, n);
  const roadW = (ROAD_W / TILE) * s;
  const isGap = def.ai?.gap;
  if (alpha < 1) drawPieceGround(ctx, pl, view);
  if (!isGap) {
    // outline: darker and wider for raised / pillar pieces
    const raised = pl.piece.e > 0 || def.support === 'pillars' || id === 'bridge';
    ctx.strokeStyle = raised ? ASPHALT_DARK : 'rgba(45,48,71,0.35)';
    ctx.lineWidth = roadW + Math.max(2, s * (raised ? 0.1 : 0.04));
    strokePath(ctx, pts);
    ctx.strokeStyle = SURFACE_COLORS[def.group !== 'stunt' ? (pl.piece.s ?? 0) : 0]?.map ?? ASPHALT;
    ctx.lineWidth = roadW;
    strokePath(ctx, pts);
    if (s >= 16) {
      ctx.strokeStyle = 'rgba(247,243,234,0.9)';
      ctx.lineWidth = Math.max(1, s * 0.02);
      ctx.setLineDash([s * 0.08, s * 0.08]);
      if (id !== 'start') strokePath(ctx, pts);
      ctx.setLineDash([]);
    }
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.setLineDash([s * 0.1, s * 0.08]);
    strokePath(ctx, pts);
    ctx.setLineDash([]);
  }

  const c = toScreen(view, pl.center.x, pl.center.z);
  const dirAt = (u: number) => {
    const a = def.mapPath(Math.max(0, u - 0.02)).p.clone().applyMatrix4(pl.matrix);
    const b = def.mapPath(Math.min(1, u + 0.02)).p.clone().applyMatrix4(pl.matrix);
    const dx = b.x - a.x, dz = b.z - a.z;
    const L = Math.hypot(dx, dz) || 1;
    return [dx / L, dz / L] as const;
  };
  const ptAt = (u: number) => {
    const p = def.mapPath(u).p.clone().applyMatrix4(pl.matrix);
    return toScreen(view, p.x, p.z);
  };

  if (id === 'loop') {
    ctx.strokeStyle = '#f4a6b8';
    ctx.lineWidth = Math.max(2, s * 0.09);
    ctx.beginPath();
    ctx.arc(c[0], c[1], s * 0.27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#d9607e';
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.stroke();
  } else if (id === 'cork' || id === 'corkl') {
    ctx.strokeStyle = '#f4a6b8';
    ctx.lineWidth = Math.max(2, s * 0.07);
    for (let k = 1; k <= 5; k++) {
      const u = 0.2 + k * 0.1;
      const [x, y] = ptAt(u);
      const [dx, dy] = dirAt(u);
      ctx.beginPath();
      ctx.ellipse(x, y, s * 0.2, s * 0.08, Math.atan2(dy, dx) + Math.PI / 2, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (id === 'tunnel' || id === 'halfpipe') {
    // tunnel: a dark roof over the road; half-pipe: pink walls on both sides
    const [x0, y0] = ptAt(0.12), [x1, y1] = ptAt(0.88);
    const [dx, dy] = dirAt(0.5);
    const px = -dy, py = dx;
    const w = id === 'tunnel' ? roadW * 0.62 : roadW * 0.62;
    ctx.strokeStyle = id === 'tunnel' ? 'rgba(47,50,69,0.75)' : '#f4a6b8';
    ctx.lineWidth = id === 'tunnel' ? roadW * 1.15 : Math.max(2, s * 0.08);
    if (id === 'tunnel') {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    } else {
      for (const sg of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x0 + px * w * sg, y0 + py * w * sg);
        ctx.lineTo(x1 + px * w * sg, y1 + py * w * sg);
        ctx.stroke();
      }
    }
  } else if (id === 'chicane') {
    // the two blocks
    ctx.fillStyle = '#d9d1c5';
    ctx.strokeStyle = '#e5566d';
    ctx.lineWidth = Math.max(1, s * 0.03);
    for (const b of CHICANE_BLOCKS) {
      const corners = [
        [b.x - b.w / 2, b.z - 0.9],
        [b.x + b.w / 2, b.z - 0.9],
        [b.x + b.w / 2, b.z + 0.9],
        [b.x - b.w / 2, b.z + 0.9],
      ].map(([x, z]) => {
        const p = new Vector3(x, 0, z).applyMatrix4(pl.matrix);
        return toScreen(view, p.x, p.z);
      });
      ctx.beginPath();
      corners.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (id === 'kicker') {
    ctx.fillStyle = '#ffd27a';
    ctx.strokeStyle = '#3a3d4f';
    ctx.lineWidth = Math.max(1, s * 0.02);
    for (const u of [0.35, 0.6, 0.85]) {
      const [x, y] = ptAt(u);
      const [dx, dy] = dirAt(u);
      chevron(ctx, x, y, dx, dy, s * 0.16);
    }
  } else if (id === 'start') {
    // checkered line at the entry edge
    const [x, y] = ptAt(0.03);
    const [dx, dy] = dirAt(0.03);
    const px = -dy, py = dx;
    const cells = 6;
    const w = roadW / cells;
    for (let k = 0; k < cells; k++)
      for (let r = 0; r < 2; r++) {
        ctx.fillStyle = (k + r) % 2 ? '#2f3245' : '#fbf6ec';
        const off = -roadW / 2 + w * k;
        const bx = x + px * off + dx * r * w, by = y + py * off + dy * r * w;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + px * w, by + py * w);
        ctx.lineTo(bx + px * w + dx * w, by + py * w + dy * w);
        ctx.lineTo(bx + dx * w, by + dy * w);
        ctx.fill();
      }
    const [ax, ay] = ptAt(0.55);
    const [adx, ady] = dirAt(0.55);
    ctx.fillStyle = '#f4845f';
    ctx.strokeStyle = 'white';
    ctx.lineWidth = Math.max(1, s * 0.03);
    arrow(ctx, ax, ay, adx, ady, s * 0.24);
  } else if (id === 'slope' || id === 'ramp') {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const [x, y] = ptAt(0.5);
    const [dx, dy] = dirAt(0.5);
    arrow(ctx, x, y, dx, dy, s * 0.15, false);
  }

  // elevation badge
  if (pl.piece.e > 0 && s >= 12) {
    const r = Math.max(7, s * 0.15);
    const bx = c[0] + s * 0.3, by = c[1] - s * 0.3;
    ctx.fillStyle = '#2d3047';
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'white';
    ctx.font = `800 ${Math.round(r * 1.2)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(pl.piece.e), bx, by + 1);
  }
  ctx.restore();
}

function chevron(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, size: number) {
  const px = -dy, py = dx;
  ctx.beginPath();
  ctx.moveTo(x + dx * size, y + dy * size);
  ctx.lineTo(x + px * size - dx * size * 0.2, y + py * size - dy * size * 0.2);
  ctx.lineTo(x + px * size * 0.6 - dx * size * 0.6, y + py * size * 0.6 - dy * size * 0.6);
  ctx.lineTo(x + dx * size * 0.3, y + dy * size * 0.3);
  ctx.lineTo(x - px * size * 0.6 - dx * size * 0.6, y - py * size * 0.6 - dy * size * 0.6);
  ctx.lineTo(x - px * size - dx * size * 0.2, y - py * size - dy * size * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, size: number, outline = true) {
  const px = -dy, py = dx;
  ctx.beginPath();
  ctx.moveTo(x + dx * size, y + dy * size);
  ctx.lineTo(x - dx * size * 0.7 + px * size * 0.7, y - dy * size * 0.7 + py * size * 0.7);
  ctx.lineTo(x - dx * size * 0.3, y - dy * size * 0.3);
  ctx.lineTo(x - dx * size * 0.7 - px * size * 0.7, y - dy * size * 0.7 - py * size * 0.7);
  ctx.closePath();
  ctx.fill();
  if (outline) ctx.stroke();
}

/** Small square thumbnail of a track for menus. */
export function trackThumbnail(track: TrackData, px: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d');
  if (ctx) drawTrackMap(ctx, track, { ox: 0, oy: 0, scale: 1 }, { cropToTrack: true });
  return c;
}

/** Icon of a single piece (rotation 0) for the editor palette. */
export function pieceIcon(id: string, px: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1);
  c.width = c.height = Math.round(px * dpr);
  c.style.width = c.style.height = px + 'px';
  const ctx = c.getContext('2d');
  const def = PIECES[id];
  if (!ctx || !def) return c;
  ctx.scale(dpr, dpr);
  const cells = Math.max(def.size[0], def.size[1]);
  const scale = px / cells;
  ctx.fillStyle = '#bfe3a6';
  ctx.fillRect(0, 0, px, px);
  const pl = place({ id, i: 0, j: 0, r: 0, e: 0 });
  const view: MapView = { ox: (px - def.size[0] * scale) / 2, oy: (px - def.size[1] * scale) / 2, scale };
  drawPieceGround(ctx, pl, view);
  drawPiece(ctx, pl, view);
  return c;
}
