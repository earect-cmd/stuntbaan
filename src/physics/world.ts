import type RAPIER_T from '@dimforge/rapier3d-compat';
import { BufferGeometry, ConeGeometry, CylinderGeometry, DodecahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { GRAVITY, GROUP_SCENERY, GROUP_WORLD, PHYS_DT } from '../core/constants';
import type { BuiltTrack } from '../track/builder';
import { RAPIER } from './rapier';

export interface PhysicsWorld {
  world: RAPIER_T.World;
  terrainHandle: number;
  /** Colliders the tyres treat as grass (terrain, rocks, trees). */
  offroad: Set<number>;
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

  // Trees and rocks are solid: one combined triangle mesh (one collider is far
  // cheaper per step than hundreds). Shapes match render/trackMesh.ts. The
  // wheel rays ignore this group; the car body and wheel spheres hit it.
  const sc = sceneryMesh(built);
  if (sc.indices.length) {
    world.createCollider(
      R.ColliderDesc.trimesh(sc.positions, sc.indices).setFriction(0.5).setCollisionGroups(GROUP_SCENERY),
    );
  }
  const offroad = new Set([terrain.handle]);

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
  return { world, terrainHandle: terrain.handle, offroad };
}

/** Collision geometry of all trees (trunk + crown) and rocks. */
export function sceneryMesh(built: BuiltTrack): { positions: Float32Array; indices: Uint32Array } {
  const pos: number[] = [];
  const idx: number[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  const v = new Vector3();
  const add = (g: BufferGeometry, mat: Matrix4) => {
    const p = g.getAttribute('position');
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mat);
      pos.push(v.x, v.y, v.z);
    }
    const ix = g.getIndex();
    if (ix) for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(base + i);
  };
  const trunk = new CylinderGeometry(0.45, 0.45, 2.2, 6).translate(0, 1.1, 0);
  const crown = new ConeGeometry(2.6, 4.2, 7).translate(0, 3.6, 0);
  const rock = new DodecahedronGeometry(1.3, 0);
  const yAxis = new Vector3(0, 1, 0);
  for (const t of built.scenery.trees) {
    q.setFromAxisAngle(yAxis, t.r);
    m.compose(v.set(t.x, t.y - 0.2, t.z), q, new Vector3(t.s, t.h, t.s));
    add(trunk, m);
    add(crown, m);
  }
  const rAxis = new Vector3(0.3, 1, 0.2).normalize();
  for (const r of built.scenery.rocks) {
    q.setFromAxisAngle(rAxis, r.r);
    m.compose(v.set(r.x, r.y, r.z), q, new Vector3(r.s, r.s * 0.7, r.s));
    add(rock, m);
  }
  trunk.dispose();
  crown.dispose();
  rock.dispose();
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
