import type RAPIER_T from '@dimforge/rapier3d-compat';
import { GRAVITY, GROUP_WORLD, PHYS_DT } from '../core/constants';
import type { BuiltTrack } from '../track/builder';
import { RAPIER } from './rapier';

export interface PhysicsWorld {
  world: RAPIER_T.World;
  terrainHandle: number;
}

/** Creates the physics world with the static terrain and track colliders. */
export function createPhysicsWorld(built: BuiltTrack): PhysicsWorld {
  const R = RAPIER();
  const world = new R.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = PHYS_DT;
  world.integrationParameters.numSolverIterations = 4;

  // terrain heightfield (Rapier wants column-major: column = x, row = z)
  const t = built.terrain;
  const n = t.nv;
  const hf = new Float32Array(n * n);
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) hf[a * n + b] = t.heights[b * n + a];
  const span = (n - 1) * t.step;
  const td = R.ColliderDesc.heightfield(n - 1, n - 1, hf, { x: span, y: 1, z: span })
    .setTranslation(t.origin + span / 2, 0, t.origin + span / 2)
    .setFriction(0.8)
    .setCollisionGroups(GROUP_WORLD);
  const terrain = world.createCollider(td);

  // track surfaces
  const s = built.solid;
  if (s.indices.length) {
    const rd = R.ColliderDesc.trimesh(new Float32Array(s.positions), new Uint32Array(s.indices))
      .setFriction(0.15)
      .setCollisionGroups(GROUP_WORLD);
    world.createCollider(rd);
  }

  // invisible walls around the landscape
  const c = t.origin + span / 2;
  const half = span / 2;
  for (const [x, z, hx, hz] of [
    [c, t.origin, half, 1],
    [c, t.origin + span, half, 1],
    [t.origin, c, 1, half],
    [t.origin + span, c, 1, half],
  ]) {
    world.createCollider(R.ColliderDesc.cuboid(hx, 60, hz).setTranslation(x, 30, z).setCollisionGroups(GROUP_WORLD));
  }
  return { world, terrainHandle: terrain.handle };
}
