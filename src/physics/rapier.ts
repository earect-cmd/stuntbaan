import type RAPIER_T from '@dimforge/rapier3d-compat';

let mod: typeof RAPIER_T | null = null;

/** Loads the physics engine (WebAssembly, bundled — no network needed). */
export async function initRapier(): Promise<typeof RAPIER_T> {
  if (mod) return mod;
  const m = (await import('@dimforge/rapier3d-compat')).default;
  await m.init();
  mod = m;
  return m;
}

export function RAPIER(): typeof RAPIER_T {
  if (!mod) throw new Error('Rapier not initialised');
  return mod;
}
