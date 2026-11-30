import type RAPIER_T from '@dimforge/rapier3d-compat';
import { BufferGeometry, DodecahedronGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { Part, TreeKind, buildingParts, partGeometry, treeParts } from '../track/themes';
import { GRAVITY, GROUP_SCENERY, GROUP_WORLD, PHYS_DT } from '../core/constants';
import type { BuiltTrack } from '../track/builder';
import { RAPIER } from './rapier';

export interface PhysicsWorld {
  world: RAPIER_T.World;
  terrainHandle: number;
  /** Colliders the tyres treat as grass (terrain, rocks, trees). */
  offroad: Set<number>;
  /** track collider handle -> road surface (0 asphalt, 1 dirt, 2 ice) */
  surfaceOf: Map<number, number>;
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
  // one collider per road surface, so the tyres know what they drive on
  const surfaceOf = new Map<number, number>();
  built.solids.forEach((s, surf) => {
    if (!s.indices.length) return;
    const rd = R.ColliderDesc.trimesh(new Float32Array(s.positions), new Uint32Array(s.indices))
      .setFriction(surf === 2 ? 0.05 : 0.15)
      .setCollisionGroups(GROUP_WORLD);
    surfaceOf.set(world.createCollider(rd).handle, surf);
  });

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
  return { world, terrainHandle: terrain.handle, offroad, surfaceOf };
}

/** Collision geometry of all trees, rocks and buildings (same shapes as drawn). */
export function sceneryMesh(built: BuiltTrack): { positions: Float32Array; indices: Uint32Array } {
  const pos: number[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  const v = new Vector3();
  const addGeo = (g: BufferGeometry) => {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) pos.push(p.getX(i), p.getY(i), p.getZ(i));
    g.dispose();
  };
  const yAxis = new Vector3(0, 1, 0);
  const solidTree = new Map<TreeKind, Part[]>();
  for (const t of built.scenery.trees) {
    if (!solidTree.has(t.kind)) solidTree.set(t.kind, treeParts(t.kind).filter((p) => p.solid !== false));
    q.setFromAxisAngle(yAxis, t.r);
    m.compose(v.set(t.x, t.y - 0.2, t.z), q, new Vector3(t.s, t.h, t.s));
    for (const part of solidTree.get(t.kind)!) addGeo(partGeometry(part, m));
  }
  for (const b of built.scenery.buildings) {
    q.setFromAxisAngle(yAxis, b.r);
    m.compose(v.set(b.x, b.y, b.z), q, new Vector3(1, 1, 1));
    for (const part of buildingParts(b.kind)) if (part.solid !== false) addGeo(partGeometry(part, m));
  }
  const rock0 = new DodecahedronGeometry(1.3, 0);
  const rock = rock0.index ? rock0.toNonIndexed() : rock0;
  const rAxis = new Vector3(0.3, 1, 0.2).normalize();
  for (const r of built.scenery.rocks) {
    q.setFromAxisAngle(rAxis, r.r);
    m.compose(v.set(r.x, r.y, r.z), q, new Vector3(r.s, r.s * 0.7, r.s));
    addGeo(rock.clone().applyMatrix4(m));
  }
  rock.dispose();
  const positions = new Float32Array(pos);
  const indices = new Uint32Array(pos.length / 3);
  for (let i = 0; i < indices.length; i++) indices[i] = i;
  return { positions, indices };
}
