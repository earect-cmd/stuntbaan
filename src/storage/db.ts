import type { TrackData } from '../track/types';
import type { GhostData } from '../game/ghost';

/**
 * Local storage on the device: IndexedDB for tracks, ghosts and best times
 * (no server, no account). Settings live in localStorage.
 */
const DB_NAME = 'stuntbaan';
const DB_VERSION = 1;
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('ghosts')) d.createObjectStore('ghosts', { keyPath: 'trackId' });
        if (!d.objectStoreNames.contains('bests')) d.createObjectStore('bests', { keyPath: 'trackId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const r = fn(t.objectStore(store));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

// ---------------------------------------------------------------- tracks
export async function listUserTracks(): Promise<TrackData[]> {
  try {
    const all = await tx<TrackData[]>('tracks', 'readonly', (s) => s.getAll());
    return all.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
export async function getUserTrack(id: string): Promise<TrackData | undefined> {
  return tx<TrackData | undefined>('tracks', 'readonly', (s) => s.get(id));
}
export async function saveUserTrack(t: TrackData): Promise<void> {
  await tx('tracks', 'readwrite', (s) => s.put({ ...t, builtin: false }));
}
export async function deleteUserTrack(id: string): Promise<void> {
  await tx('tracks', 'readwrite', (s) => s.delete(id));
  await tx('ghosts', 'readwrite', (s) => s.delete(id));
  await tx('bests', 'readwrite', (s) => s.delete(id));
}

// ---------------------------------------------------------------- ghosts
export async function getGhost(trackId: string): Promise<GhostData | undefined> {
  try {
    return await tx<GhostData | undefined>('ghosts', 'readonly', (s) => s.get(trackId));
  } catch {
    return undefined;
  }
}
export async function saveGhost(g: GhostData): Promise<void> {
  await tx('ghosts', 'readwrite', (s) => s.put(g));
}

// ---------------------------------------------------------------- best times
export interface BestTime {
  trackId: string;
  time: number;
  lap: number;
}
export async function getBest(trackId: string): Promise<BestTime | undefined> {
  try {
    return await tx<BestTime | undefined>('bests', 'readonly', (s) => s.get(trackId));
  } catch {
    return undefined;
  }
}
export async function saveBest(b: BestTime): Promise<void> {
  await tx('bests', 'readwrite', (s) => s.put(b));
}

// ---------------------------------------------------------------- settings
export type ControlMethod = 'buttons' | 'tilt';
export interface Settings {
  control: ControlMethod;
  tiltSensitivity: number; // degrees of tilt for full steering (smaller = more sensitive)
  tiltCenter: number;
  quality: 'low' | 'high';
  sound: boolean;
  camera: 0 | 1 | 2;
  /** legacy (before opponents had names) */
  difficulty?: 0 | 1 | 2;
  /** chosen AI opponent (drivers.ts) and own car (cars.ts) */
  opponent: string;
  car: string;
  /** steering help in loops and corkscrews */
  assist: boolean;
}
const DEFAULTS: Settings = {
  control: 'buttons',
  tiltSensitivity: 22,
  tiltCenter: 0,
  quality: 'high',
  sound: true,
  camera: 0,
  opponent: 'sam',
  car: 'swift',
  assist: true,
};
const SKEY = 'stuntbaan.settings';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SKEY);
    const saved = raw ? JSON.parse(raw) : null;
    const s = saved ? { ...DEFAULTS, ...saved } : { ...DEFAULTS };
    if (!raw) {
      // first start: phones get the lighter quality
      const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
      if (coarse) s.quality = 'low';
    }
    // older saves had a difficulty level instead of a named opponent
    if (s.opponent === undefined || (saved && !saved.opponent && typeof s.difficulty === 'number')) s.opponent = ['clara', 'sam', 'rex'][s.difficulty ?? 1];
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}
export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(SKEY, JSON.stringify(s));
  } catch {
    /* private mode: ignore */
  }
}
