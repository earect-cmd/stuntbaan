import './editor.css';
import { toast } from '../ui/dom';
import { canStack, place, sharesEdge } from '../track/layout';
import { rotatedSize } from '../track/layout';
import { PALETTE_ORDER, PIECES, getPiece, surfaceAllowed } from '../track/pieces';
import { SURFACE_COLORS, SURFACE_NAMES } from '../core/surfaces';
import { THEMES, THEME_ORDER } from '../track/themes';
import { Validation, validate } from '../track/route';
import { BUILTIN_TRACKS } from '../track/tracks/index';
import { TrackData, flatTerrain, newTrackId, setTerrainLevel, terrainLevel } from '../track/types';
import { deleteUserTrack, listUserTracks, saveUserTrack } from '../storage/db';
import { MapView, drawPiece, drawTrackMap, fitView, pieceIcon, safePlace, trackThumbnail } from './mapdraw';

/**
 * Circuit editor: a top-down view of the grid where pieces are placed,
 * rotated, removed and the terrain is raised or lowered. Works with mouse and
 * keyboard on a laptop and with taps, drags and pinches on a phone.
 */

export interface EditorHost {
  /** Start a solo test race on this (validated) track; the host returns to the editor afterwards by calling openEditor again with the same track. */
  testDrive(track: TrackData): void;
  /** Back to the main menu. */
  exit(): void;
}

export const MAX_ELEVATION = 6;

// ============================================================ pure helpers

/** Cells covered by piece number `idx`. */
export function pieceCells(track: TrackData, idx: number): [number, number][] {
  const [id, i, j, r, e] = track.pieces[idx];
  const pl = safePlace({ id, i, j, r, e });
  return pl ? pl.cells : [[i, j]];
}

/** Indices of all pieces covering cell (i, j) (two at a crossing). */
export function piecesAt(track: TrackData, i: number, j: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < track.pieces.length; k++) if (pieceCells(track, k).some(([a, b]) => a === i && b === j)) out.push(k);
  return out;
}

/** Index of the piece covering cell (i, j) - the highest one at a crossing - or -1. */
export function pieceIndexAt(track: TrackData, i: number, j: number): number {
  let best = -1;
  for (const k of piecesAt(track, i, j)) if (best < 0 || track.pieces[k][4] >= track.pieces[best][4]) best = k;
  return best;
}

function placementOf(track: TrackData, k: number) {
  const [id, i, j, r, e] = track.pieces[k];
  return safePlace({ id, i, j, r, e });
}

/** Indices of pieces overlapping a footprint. */
function overlapping(track: TrackData, i0: number, j0: number, rw: number, rl: number, skip = -1): number[] {
  const out: number[] = [];
  for (let k = 0; k < track.pieces.length; k++) {
    if (k === skip) continue;
    if (pieceCells(track, k).some(([a, b]) => a >= i0 && a < i0 + rw && b >= j0 && b < j0 + rl)) out.push(k);
  }
  return out;
}

/** Removes the pieces in `ks` that cannot cross piece `idx`; returns the new index of `idx`. */
function removeUnstackable(track: TrackData, idx: number, ks: number[]): number {
  const me = placementOf(track, idx);
  const piece = track.pieces[idx];
  for (const k of [...ks].sort((a, b) => b - a)) {
    const other = placementOf(track, k);
    if (me && other && canStack(me, other)) continue;
    track.pieces.splice(k, 1);
  }
  return track.pieces.indexOf(piece);
}

/** Top-left anchor and size of a piece footprint centred on cell (ci, cj), clamped to the grid. */
export function footprintAt(track: TrackData, id: string, ci: number, cj: number, r: number) {
  const [rw, rl] = rotatedSize(getPiece(id), r);
  const i0 = Math.max(0, Math.min(track.size - rw, ci - Math.floor((rw - 1) / 2)));
  const j0 = Math.max(0, Math.min(track.size - rl, cj - Math.floor((rl - 1) / 2)));
  return { i0, j0, rw, rl };
}

/**
 * Picks an elevation for piece `idx` so that it lines up with a neighbouring
 * piece it connects to. Keeps the current elevation when nothing connects.
 */
export function autoElevate(track: TrackData, idx: number): boolean {
  const [id, i, j, r, e] = track.pieces[idx];
  const def = PIECES[id];
  if (!def) return false;
  const me = place({ id, i, j, r, e: 0 });
  for (let k = 0; k < me.conns.length; k++) {
    const c = me.conns[k];
    for (const q of piecesAt(track, c.next[0], c.next[1])) {
      if (q === idx) continue;
      const other = placementOf(track, q);
      if (!other) continue;
      const back = (c.dir + 2) % 4;
      const qc = other.conns.find((oc) => oc.dir === back && oc.edge.distanceTo(c.edge) < 0.5);
      if (!qc) continue;
      const want = qc.height - def.connectors[k].h;
      if (want >= 0 && want <= MAX_ELEVATION) {
        track.pieces[idx][4] = want;
        return true;
      }
    }
  }
  if (def.support === 'pillars' && e === 0) track.pieces[idx][4] = 1;
  return false;
}

/**
 * Places a piece centred on cell (ci, cj). Pieces under its footprint are
 * replaced - except at a crossing: a raised road may pass over a road that
 * runs the other way (and a road may be laid under a raised one). A new
 * start/finish replaces the old one. Returns the new index.
 */
export function placePiece(track: TrackData, id: string, ci: number, cj: number, r: number): number {
  const { i0, j0, rw, rl } = footprintAt(track, id, ci, cj, r);
  if (getPiece(id).isStart) {
    for (let k = track.pieces.length - 1; k >= 0; k--) if (PIECES[track.pieces[k][0]]?.isStart) track.pieces.splice(k, 1);
  }
  const rr = ((r % 4) + 4) % 4;
  const under = overlapping(track, i0, j0, rw, rl);
  const probe = place({ id, i: i0, j: j0, r: rr, e: 0 });
  // a piece that runs the same way as the new one is being replaced: keep its level
  const same = under.filter((k) => {
    const o = placementOf(track, k);
    return !o || sharesEdge(probe, o);
  });
  const crossing = under.filter((k) => !same.includes(k));
  const e0 = same.length ? track.pieces[same[0]][4] : 0;
  // a replaced piece's road surface carries over (dirt stays dirt)
  const s0 = same.length ? (track.pieces[same[0]][5] ?? 0) : 0;
  track.pieces.push(s0 && surfaceAllowed(getPiece(id)) ? [id, i0, j0, rr, e0, s0] : [id, i0, j0, rr, e0]);
  let idx = track.pieces.length - 1;
  const linked = autoElevate(track, idx);
  if (!linked && crossing.length && !same.length) {
    // no neighbour decides the level: go over or under the crossing road
    const def = getPiece(id);
    let top = 0;
    for (const k of crossing) {
      const o = placementOf(track, k);
      if (o) top = Math.max(top, ...o.conns.map((c) => c.height));
    }
    if (def.support === 'pillars') track.pieces[idx][4] = Math.min(MAX_ELEVATION, top + 1);
    else track.pieces[idx][4] = 0;
  }
  idx = removeUnstackable(track, idx, under);
  return idx;
}

/** Rotates piece `idx` a quarter turn clockwise (keeps its anchor). Returns its new index. */
export function rotatePiece(track: TrackData, idx: number): number {
  const p = track.pieces[idx];
  const r = (p[3] + 1) % 4;
  const { i0, j0, rw, rl } = footprintAt(track, p[0], p[1], p[2], r);
  const under = overlapping(track, i0, j0, rw, rl, idx);
  p[1] = i0;
  p[2] = j0;
  p[3] = r;
  autoElevate(track, idx);
  return removeUnstackable(track, idx, under);
}

/**
 * Paints the road surface (0 asphalt, 1 dirt, 2 ice) of the piece at (i, j).
 * Returns false when there is no piece or it is a stunt (those stay asphalt).
 */
export function paintPiece(track: TrackData, i: number, j: number, surface: number): boolean {
  const k = pieceIndexAt(track, i, j);
  if (k < 0) return false;
  const p = track.pieces[k];
  if (!surfaceAllowed(getPiece(p[0]))) return false;
  if ((p[5] ?? 0) === surface) return false;
  if (surface === 0) p.length = 5;
  else p[5] = surface;
  return true;
}

/** Removes the piece covering (i, j). */
export function erasePiece(track: TrackData, i: number, j: number): boolean {
  const k = pieceIndexAt(track, i, j);
  if (k < 0) return false;
  track.pieces.splice(k, 1);
  return true;
}

/**
 * Raise / lower tool. On a piece: changes its elevation (0..6).
 * On an empty cell: changes its four terrain corners (-1..8, -1 = lake).
 */
export function raiseAt(track: TrackData, i: number, j: number, delta: number): 'piece' | 'terrain' | null {
  if (i < 0 || j < 0 || i >= track.size || j >= track.size) return null;
  const k = pieceIndexAt(track, i, j);
  if (k >= 0) {
    const e = track.pieces[k][4];
    const ne = Math.max(0, Math.min(MAX_ELEVATION, e + delta));
    if (ne === e) return null;
    track.pieces[k][4] = ne;
    return 'piece';
  }
  let changed = false;
  for (const [a, b] of [
    [i, j],
    [i + 1, j],
    [i, j + 1],
    [i + 1, j + 1],
  ]) {
    const l = terrainLevel(track, a, b);
    const nl = Math.max(-1, Math.min(8, l + delta));
    if (nl !== l) {
      setTerrainLevel(track, a, b, nl);
      changed = true;
    }
  }
  return changed ? 'terrain' : null;
}

export function createNewTrack(name = 'My circuit'): TrackData {
  const size = 30;
  return {
    v: 1,
    id: newTrackId(),
    name,
    laps: 2,
    size,
    pieces: [['start', 14, 15, 0, 0]],
    terrain: flatTerrain(size),
    builtin: false,
  };
}

export function copyTrack(t: TrackData, name?: string): TrackData {
  const c: TrackData = JSON.parse(JSON.stringify(t));
  c.id = newTrackId();
  c.name = name ?? t.name + ' copy';
  c.builtin = false;
  delete c.seed;
  return c;
}

// ============================================================ UI

type Tool = 'place' | 'erase' | 'raise' | 'lower' | 'paint' | 'pan';

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
};

function button(label: string, cls: string, onClick: () => void, title = ''): HTMLButtonElement {
  const b = h('button', 'btn ' + cls);
  b.innerHTML = label;
  if (title) b.title = title;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

export function openEditor(root: HTMLElement, host: EditorHost, initial?: TrackData): { close(): void } {
  let track: TrackData;
  let inDb = false;
  if (!initial) track = createNewTrack();
  else if (initial.builtin) track = copyTrack(initial, initial.name + ' (copy)');
  else {
    track = JSON.parse(JSON.stringify(initial));
    inDb = true;
  }
  let dirty = !inDb;
  let tool: Tool = 'place';
  let paint = 1;
  let selected = 'straight';
  let rot = 0;
  let lastPlaced = -1;
  let hover: [number, number] | null = null;
  let validation: Validation = validate(track);
  let showIssues = false;
  const undoStack: string[] = [];
  const redoStack: string[] = [];

  // ------------------------------------------------ DOM
  const el = h('div', 'editor');
  const canvas = h('canvas', 'ed-canvas');
  el.appendChild(canvas);

  const top = h('div', 'ed-top');
  const side = h('div', 'ed-side');
  const hintBar = h('div', 'ed-hint');
  const issues = h('div', 'ed-issues panel');
  el.append(top, side, hintBar, issues);

  // top bar
  const backBtn = button('&larr;', 'small icon', () => tryExit(), 'Back to menu');
  const fileBtn = button('File', 'small', () => openFilePanel());
  const nameEl = h('div', 'ed-name');
  const undoBtn = button('&#8630;', 'small icon', () => undo(), 'Undo (Ctrl+Z)');
  const redoBtn = button('&#8631;', 'small icon', () => redo(), 'Redo (Ctrl+Y)');
  const saveBtn = button('Save', 'small', () => void save());
  const badge = button('', 'small ed-badge', () => {
    showIssues = !showIssues;
    renderIssues();
  });
  const testBtn = button('&#9654; Test drive', 'small primary', () => void testDrive());
  top.append(backBtn, fileBtn, nameEl, undoBtn, redoBtn, saveBtn, badge, testBtn);

  // sidebar: tools + palette
  const tools = h('div', 'ed-tools');
  const toolDefs: [Tool | 'rotate', string, string][] = [
    ['place', '&#10010;', 'Place (tap again on a new piece to rotate it)'],
    ['rotate', '&#10227;', 'Rotate (R)'],
    ['erase', '&#128465;', 'Delete (Del)'],
    ['raise', '&#9650;', 'Raise terrain / piece height (+)'],
    ['lower', '&#9660;', 'Lower terrain / piece height (-)'],
    ['paint', '&#127912;', 'Road surface: asphalt, dirt or ice'],
    ['pan', '&#9995;', 'Move the map'],
  ];
  const toolBtns = new Map<string, HTMLButtonElement>();
  for (const [t, icon, title] of toolDefs) {
    const b = button(icon, 'small icon', () => (t === 'rotate' ? rotate() : setTool(t)), title);
    toolBtns.set(t, b);
    tools.appendChild(b);
  }
  const pal = h('div', 'ed-palette');
  const palBtns = new Map<string, HTMLElement>();
  for (const id of PALETTE_ORDER) {
    const def = PIECES[id];
    if (!def) continue;
    const item = h('button', 'ed-pal-item');
    item.appendChild(pieceIcon(id, 38));
    item.appendChild(h('span', '', def.name));
    item.title = def.hint;
    item.addEventListener('click', () => {
      selected = id;
      lastPlaced = -1;
      setTool('place');
    });
    palBtns.set(id, item);
    pal.appendChild(item);
  }
  // surface choice, shown while the paint tool is active
  const paintRow = h('div', 'ed-paint');
  const paintBtns: HTMLButtonElement[] = [];
  SURFACE_NAMES.forEach((name, s) => {
    const b = button(`<span class="swatch" style="background:${SURFACE_COLORS[s].map}"></span>${name}`, 'small', () => {
      paint = s;
      refreshUI();
    });
    paintBtns.push(b);
    paintRow.appendChild(b);
  });
  side.append(tools, paintRow, pal);
  root.appendChild(el);

  // ------------------------------------------------ view
  const ctx = canvas.getContext('2d')!;
  let view: MapView = { ox: 0, oy: 0, scale: 20 };
  let W = 0, H = 0;
  const mapArea = () => {
    const sw = side.getBoundingClientRect().width;
    const th = top.getBoundingClientRect().height;
    return { x: sw + 8, y: th + 8, w: Math.max(50, W - sw - 16), h: Math.max(50, H - th - 16) };
  };
  function resize() {
    const r = el.getBoundingClientRect();
    W = r.width;
    H = r.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    requestDraw();
  }
  function fitAll() {
    const a = mapArea();
    const v = fitView({ i0: 0, j0: 0, i1: track.size - 1, j1: track.size - 1 }, a.w, a.h, 0.3);
    view = { ox: v.ox + a.x, oy: v.oy + a.y, scale: v.scale };
    requestDraw();
  }
  const minScale = () => Math.min(W, H) / (track.size * 1.6);
  const clampScale = (s: number) => Math.max(minScale(), Math.min(140, s));

  let drawQueued = false;
  function requestDraw() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => {
      drawQueued = false;
      draw();
    });
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#a9cfa0';
    ctx.fillRect(0, 0, W, H);
    const errCells = validation.errors.flatMap((e) => e.cells);
    const warnCells = validation.warnings.flatMap((e) => e.cells);
    drawTrackMap(ctx, track, view, { grid: true, highlight: errCells, warn: warnCells, levels: tool === 'raise' || tool === 'lower' });
    // ghost preview
    if (hover && tool === 'place') {
      const { i0, j0 } = footprintAt(track, selected, hover[0], hover[1], rot);
      const pl = place({ id: selected, i: i0, j: j0, r: rot, e: 0 });
      drawPiece(ctx, pl, view, 0.55);
      const [rw, rl] = rotatedSize(pl.def, rot);
      ctx.strokeStyle = '#f4845f';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(view.ox + i0 * view.scale, view.oy + j0 * view.scale, rw * view.scale, rl * view.scale);
      ctx.setLineDash([]);
    } else if (hover && (tool === 'erase' || tool === 'raise' || tool === 'lower' || tool === 'paint')) {
      const k = pieceIndexAt(track, hover[0], hover[1]);
      const cells = k >= 0 ? pieceCells(track, k) : [hover];
      ctx.strokeStyle = tool === 'erase' ? '#e5566d' : '#2d3047';
      ctx.lineWidth = 3;
      for (const [i, j] of cells) ctx.strokeRect(view.ox + i * view.scale + 1.5, view.oy + j * view.scale + 1.5, view.scale - 3, view.scale - 3);
    }
  }

  // ------------------------------------------------ state updates
  function refreshUI() {
    nameEl.textContent = track.name + (dirty ? ' •' : '');
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
    saveBtn.textContent = dirty ? 'Save' : 'Saved';
    const nErr = validation.errors.length;
    badge.textContent = nErr === 0 ? (validation.warnings.length ? '✓ Ready (!)' : '✓ Ready') : `✗ ${nErr} problem${nErr > 1 ? 's' : ''}`;
    badge.classList.toggle('ok', nErr === 0);
    badge.classList.toggle('bad', nErr > 0);
    testBtn.disabled = nErr > 0;
    for (const [t, b] of toolBtns) b.classList.toggle('selected', t === tool);
    for (const [id, b] of palBtns) b.classList.toggle('on', id === selected && tool === 'place');
    paintRow.style.display = tool === 'paint' ? 'flex' : 'none';
    paintBtns.forEach((b, s) => b.classList.toggle('selected', s === paint));
    const def = PIECES[selected];
    hintBar.textContent =
      tool === 'place'
        ? `${def?.name ?? ''}: ${def?.hint ?? ''}`
        : tool === 'erase'
          ? 'Tap a piece to remove it.'
          : tool === 'raise' || tool === 'lower'
            ? 'Tap empty land to make hills (or a lake), tap a piece to change its height level.'
            : tool === 'paint'
              ? `Tap a road piece to make it ${SURFACE_NAMES[paint].toLowerCase()}. Dirt and ice have less grip; stunts stay asphalt.`
            : 'Drag to move the map, pinch or scroll to zoom.';
    renderIssues();
    requestDraw();
  }

  function renderIssues() {
    issues.innerHTML = '';
    const list = [...validation.errors.map((e) => ({ ...e, err: true })), ...validation.warnings.map((e) => ({ ...e, err: false }))];
    issues.style.display = showIssues && list.length ? 'block' : 'none';
    for (const it of list.slice(0, 8)) {
      const row = h('div', 'ed-issue ' + (it.err ? 'err' : 'warn'), (it.err ? '✗ ' : '! ') + it.msg);
      if (it.cells.length) {
        row.addEventListener('click', () => {
          const [i, j] = it.cells[0];
          const a = mapArea();
          view.ox = a.x + a.w / 2 - (i + 0.5) * view.scale;
          view.oy = a.y + a.h / 2 - (j + 0.5) * view.scale;
          requestDraw();
        });
      }
      issues.appendChild(row);
    }
  }

  function changed() {
    dirty = true;
    validation = validate(track);
    if (validation.errors.length === 0) showIssues = false;
    refreshUI();
  }

  function commit(fn: () => boolean | void) {
    const snap = JSON.stringify(track);
    const res = fn();
    if (res === false || JSON.stringify(track) === snap) return;
    undoStack.push(snap);
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    changed();
  }

  function undo() {
    const s = undoStack.pop();
    if (!s) return;
    redoStack.push(JSON.stringify(track));
    track = JSON.parse(s);
    lastPlaced = -1;
    changed();
  }
  function redo() {
    const s = redoStack.pop();
    if (!s) return;
    undoStack.push(JSON.stringify(track));
    track = JSON.parse(s);
    lastPlaced = -1;
    changed();
  }

  function setTool(t: Tool) {
    tool = t;
    if (t !== 'place') lastPlaced = -1;
    refreshUI();
  }

  function rotate() {
    rot = (rot + 1) % 4;
    if (lastPlaced >= 0 && lastPlaced < track.pieces.length && track.pieces[lastPlaced][0] === selected) {
      commit(() => {
        lastPlaced = rotatePiece(track, lastPlaced);
      });
    } else refreshUI();
  }

  function tapCell(i: number, j: number) {
    if (i < 0 || j < 0 || i >= track.size || j >= track.size) return;
    if (tool === 'place') {
      const k = pieceIndexAt(track, i, j);
      if (k >= 0 && k === lastPlaced && track.pieces[k][0] === selected) {
        commit(() => {
          lastPlaced = rotatePiece(track, k);
          rot = track.pieces[lastPlaced][3];
        });
        return;
      }
      commit(() => {
        lastPlaced = placePiece(track, selected, i, j, rot);
      });
    } else if (tool === 'erase') commit(() => erasePiece(track, i, j));
    else if (tool === 'raise') commit(() => raiseAt(track, i, j, 1) !== null);
    else if (tool === 'lower') commit(() => raiseAt(track, i, j, -1) !== null);
    else if (tool === 'paint') {
      const k = pieceIndexAt(track, i, j);
      if (k >= 0 && !surfaceAllowed(getPiece(track.pieces[k][0]))) toast('Stunts, jumps and the start stay asphalt');
      else commit(() => paintPiece(track, i, j, paint));
    }
  }

  // ------------------------------------------------ pointer input
  const pointers = new Map<number, { x: number; y: number; sx: number; sy: number }>();
  let gesture: 'none' | 'tap' | 'pan' | 'pinch' = 'none';
  let panStart = { x: 0, y: 0, ox: 0, oy: 0 };
  let pinch = { d: 1, mx: 0, my: 0, scale: 1, ox: 0, oy: 0 };
  let spaceDown = false;
  const cellAt = (x: number, y: number): [number, number] => [Math.floor((x - view.ox) / view.scale), Math.floor((y - view.oy) / view.scale)];
  const local = (e: PointerEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const startPinch = () => {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, scale: view.scale, ox: view.ox, oy: view.oy };
    gesture = 'pinch';
  };

  canvas.addEventListener('pointerdown', (e) => {
    const p = local(e);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y });
    if (pointers.size === 2) startPinch();
    else if (pointers.size === 1) {
      gesture = tool === 'pan' || e.button === 1 || e.button === 2 || spaceDown ? 'pan' : 'tap';
      panStart = { x: p.x, y: p.y, ox: view.ox, oy: view.oy };
    }
    if (e.pointerType !== 'mouse') {
      hover = cellAt(p.x, p.y);
      requestDraw();
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    const ptr = pointers.get(e.pointerId);
    if (e.pointerType === 'mouse') {
      const c = cellAt(p.x, p.y);
      if (!hover || c[0] !== hover[0] || c[1] !== hover[1]) {
        hover = c;
        requestDraw();
      }
    }
    if (!ptr) return;
    ptr.x = p.x;
    ptr.y = p.y;
    if (gesture === 'tap' && Math.hypot(p.x - ptr.sx, p.y - ptr.sy) > 10) gesture = 'pan';
    if (gesture === 'pan') {
      view.ox = panStart.ox + (p.x - panStart.x);
      view.oy = panStart.oy + (p.y - panStart.y);
      requestDraw();
    } else if (gesture === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const s = clampScale((pinch.scale * d) / pinch.d);
      const wx = (pinch.mx - pinch.ox) / pinch.scale, wy = (pinch.my - pinch.oy) / pinch.scale;
      view = { scale: s, ox: mx - wx * s, oy: my - wy * s };
      requestDraw();
    }
  });
  const endPointer = (e: PointerEvent) => {
    const ptr = pointers.get(e.pointerId);
    if (!ptr) return;
    if (gesture === 'tap' && pointers.size === 1 && e.type === 'pointerup') {
      const [i, j] = cellAt(ptr.x, ptr.y);
      tapCell(i, j);
    }
    pointers.delete(e.pointerId);
    if (pointers.size === 0) gesture = 'none';
    else if (gesture === 'pinch' && pointers.size === 1) {
      // continue as pan with the remaining finger
      const [q] = [...pointers.values()];
      gesture = 'pan';
      panStart = { x: q.x, y: q.y, ox: view.ox, oy: view.oy };
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !pointers.size) {
      hover = null;
      requestDraw();
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = local(e);
      const s = clampScale(view.scale * Math.exp(-e.deltaY * 0.0015));
      const wx = (p.x - view.ox) / view.scale, wy = (p.y - view.oy) / view.scale;
      view = { scale: s, ox: p.x - wx * s, oy: p.y - wy * s };
      requestDraw();
    },
    { passive: false },
  );

  function zoomBy(f: number) {
    const a = mapArea();
    const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
    const s = clampScale(view.scale * f);
    const wx = (cx - view.ox) / view.scale, wy = (cy - view.oy) / view.scale;
    view = { scale: s, ox: cx - wx * s, oy: cy - wy * s };
    requestDraw();
  }

  // zoom buttons (handy on phones without pinch practice)
  const zoomBox = h('div', 'ed-zoom');
  zoomBox.append(button('+', 'small icon', () => zoomBy(1.25), 'Zoom in'), button('&minus;', 'small icon', () => zoomBy(0.8), 'Zoom out'), button('&#9635;', 'small icon', () => fitAll(), 'Show whole grid'));
  el.appendChild(zoomBox);

  // ------------------------------------------------ keyboard
  const onKey = (e: KeyboardEvent) => {
    if (modal) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
      e.preventDefault();
      redo();
    } else if ((e.ctrlKey || e.metaKey) && k === 's') {
      e.preventDefault();
      void save();
    } else if (k === 'r') rotate();
    else if (k === 'delete' || k === 'backspace') setTool('erase');
    else if (k === '+' || k === '=') zoomBy(1.25);
    else if (k === '-') zoomBy(0.8);
    else if (k === ' ') {
      spaceDown = true;
      e.preventDefault();
    } else if (k === 'escape') {
      if (showIssues) {
        showIssues = false;
        renderIssues();
      } else tryExit();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ') spaceDown = false;
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', resize);

  // ------------------------------------------------ file actions
  let toastTimer = 0;
  function toast(msg: string) {
    const t = h('div', 'toast', msg);
    el.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.remove(), 1600);
    setTimeout(() => t.remove(), 1700);
  }

  async function save(): Promise<boolean> {
    try {
      await saveUserTrack(track);
      inDb = true;
      dirty = false;
      refreshUI();
      toast('Saved');
      return true;
    } catch (err) {
      toast('Could not save: ' + String(err));
      return false;
    }
  }

  async function testDrive() {
    if (validation.errors.length) {
      showIssues = true;
      renderIssues();
      return;
    }
    await save();
    host.testDrive(JSON.parse(JSON.stringify(track)));
  }

  function confirmDiscard(): boolean {
    return !dirty || window.confirm('You have unsaved changes. Leave without saving?');
  }

  function tryExit() {
    if (!confirmDiscard()) return;
    host.exit();
  }

  function loadTrack(t: TrackData, fromDb: boolean) {
    track = JSON.parse(JSON.stringify(t));
    inDb = fromDb;
    dirty = !fromDb;
    undoStack.length = 0;
    redoStack.length = 0;
    lastPlaced = -1;
    validation = validate(track);
    fitAll();
    refreshUI();
  }

  // ------------------------------------------------ modal panels
  let modal: HTMLElement | null = null;
  function closeModal() {
    modal?.remove();
    modal = null;
  }
  function openModal(title: string): HTMLElement {
    closeModal();
    const bg = h('div', 'ed-modal');
    const panel = h('div', 'panel');
    const head = h('div', 'row');
    head.append(h('h2', '', title), h('div', 'spacer'), button('&times;', 'small icon', closeModal, 'Close'));
    panel.appendChild(head);
    bg.appendChild(panel);
    bg.addEventListener('pointerdown', (e) => {
      if (e.target === bg) closeModal();
    });
    el.appendChild(bg);
    modal = bg;
    return panel;
  }

  function openFilePanel() {
    const p = openModal('Circuit');
    const nameRow = h('div', 'setting');
    nameRow.appendChild(h('label', '', 'Name'));
    const input = h('input', 'ed-input');
    input.value = track.name;
    input.maxLength = 40;
    input.addEventListener('change', () => {
      const v = input.value.trim();
      if (v && v !== track.name) commit(() => void (track.name = v));
    });
    nameRow.appendChild(input);
    p.appendChild(nameRow);

    const lapRow = h('div', 'setting');
    lapRow.appendChild(h('label', '', 'Laps per race'));
    const seg = h('div', 'seg');
    for (let n = 1; n <= 5; n++) {
      const b = h('button', track.laps === n ? 'on' : '', String(n));
      b.addEventListener('click', () => {
        commit(() => void (track.laps = n));
        seg.querySelectorAll('button').forEach((x, k) => x.classList.toggle('on', k + 1 === n));
      });
      seg.appendChild(b);
    }
    lapRow.appendChild(seg);
    p.appendChild(lapRow);

    const themeRow = h('div', 'setting');
    themeRow.appendChild(h('label', '', 'Landscape'));
    const tseg = h('div', 'seg');
    for (const id of THEME_ORDER) {
      const b = h('button', (track.theme ?? 'meadow') === id ? 'on' : '', THEMES[id].name);
      b.addEventListener('click', () => {
        commit(() => void (track.theme = id === 'meadow' ? undefined : id));
        tseg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      });
      tseg.appendChild(b);
    }
    themeRow.appendChild(tseg);
    p.appendChild(themeRow);

    const r1 = h('div', 'row ed-file-actions');
    r1.append(
      button('Save', 'small mint', () => {
        input.dispatchEvent(new Event('change'));
        void save().then(closeModal);
      }),
      button('New', 'small', () => {
        if (!confirmDiscard()) return;
        closeModal();
        loadTrack(createNewTrack(), false);
      }),
      button('My circuits…', 'small', () => void openTrackList(false)),
      button('Copy a built-in…', 'small', () => void openTrackList(true)),
      button('Duplicate', 'small', () => {
        const c = copyTrack(track);
        void saveUserTrack(c).then(() => {
          closeModal();
          loadTrack(c, true);
          toast('Duplicated');
        });
      }),
      button('Delete', 'small danger', () => {
        if (!window.confirm(`Delete "${track.name}"? This cannot be undone.`)) return;
        const id = track.id;
        void (inDb ? deleteUserTrack(id) : Promise.resolve()).then(() => {
          closeModal();
          loadTrack(createNewTrack(), false);
          toast('Deleted');
        });
      }),
    );
    p.appendChild(r1);
    p.appendChild(
      h('p', 'hint-text', 'Tips: tap to place, tap the new piece again to rotate it. Use ▲▼ on empty land for hills and lakes, on a piece to raise it. Drag to move, pinch to zoom.'),
    );
  }

  async function openTrackList(builtin: boolean) {
    const tracks = builtin ? BUILTIN_TRACKS : await listUserTracks();
    const p = openModal(builtin ? 'Copy a built-in circuit' : 'My circuits');
    if (!tracks.length) {
      p.appendChild(h('p', 'hint-text', 'No saved circuits yet. Build one and press Save.'));
      return;
    }
    const grid = h('div', 'cards');
    for (const t of tracks) {
      const card = h('div', 'card');
      card.appendChild(trackThumbnail(t, 160));
      card.appendChild(h('div', 'name', t.name));
      const meta = h('div', 'meta');
      meta.append(h('span', '', `${t.pieces.length} pieces`), h('span', '', `${t.laps} lap${t.laps > 1 ? 's' : ''}`));
      card.appendChild(meta);
      card.addEventListener('click', () => {
        if (!confirmDiscard()) return;
        closeModal();
        if (builtin) loadTrack(copyTrack(t, t.name + ' (copy)'), false);
        else loadTrack(t, true);
      });
      grid.appendChild(card);
    }
    p.appendChild(grid);
  }

  // ------------------------------------------------ start
  resize();
  fitAll();
  refreshUI();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  ro?.observe(el);
  // small hook for the automated browser tests (scripts/e2e.mjs)
  const dbg = window as unknown as { __editor?: unknown };
  dbg.__editor = {
    get track() {
      return track;
    },
    select(id: string, r: number) {
      selected = id;
      rot = r;
      lastPlaced = -1;
      setTool('place');
      refreshUI();
    },
    cellCenter(i: number, j: number) {
      const r = canvas.getBoundingClientRect();
      return { x: r.left + view.ox + (i + 0.5) * view.scale, y: r.top + view.oy + (j + 0.5) * view.scale };
    },
  };

  return {
    close() {
      delete dbg.__editor;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', resize);
      ro?.disconnect();
      clearTimeout(toastTimer);
      el.remove();
    },
  };
}
