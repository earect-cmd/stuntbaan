import { beforeAll, describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { initRapier } from '../src/physics/rapier';
import { BUILTIN_TRACKS } from '../src/track/tracks/index';
import { buildTrack, terrainHeightAt } from '../src/track/builder';
import { createPhysicsWorld } from '../src/physics/world';
import { Vehicle } from '../src/physics/vehicle';
import { getCar } from '../src/game/cars';

/** Trees and rocks are solid: driving at one stops the car instead of passing through. */
describe('scenery collisions', () => {
  beforeAll(async () => {
    await initRapier();
  });

  function driveInto(kind: 'trees' | 'rocks') {
    const built = buildTrack(BUILTIN_TRACKS.find((t) => t.id === 'meadow')!);
    const phys = createPhysicsWorld(built);
    // a big obstacle on fairly flat ground, with nothing else around
    const list = built.scenery[kind].filter((o) => o.s > 1.1);
    const others = [...built.scenery.trees, ...built.scenery.rocks];
    const target = list.find((o) => {
      const h0 = terrainHeightAt(built.terrain, o.x, o.z + 20);
      if (Math.abs(h0 - o.y) > 1.5) return false;
      return !others.some((p) => p !== o && Math.abs(p.x - o.x) < 6 && p.z > o.z && p.z < o.z + 24);
    })!;
    expect(target).toBeTruthy();
    const cfg = getCar();
    const start = new Vector3(target.x, terrainHeightAt(built.terrain, target.x, target.z + 18) + 1.4, target.z + 18);
    const car = new Vehicle(phys.world, cfg, start, new Quaternion()); // faces -z, towards the obstacle
    car.offroad = phys.offroad;
    phys.world.step();
    car.body.setLinvel({ x: 0, y: 0, z: -16 }, true);
    let maxImpact = 0;
    for (let i = 0; i < 240; i++) {
      car.update(1 / 120, { throttle: 0.6, brake: 0, steer: 0, handbrake: false });
      phys.world.step();
      car.afterStep(1 / 120);
      maxImpact = Math.max(maxImpact, car.impact);
    }
    const passed = car.position.z < target.z - 2;
    if (process.env.DBG) console.log(kind, target, car.position, maxImpact);
    phys.world.free();
    return { passed, maxImpact };
  }

  it('a tree stops the car (and a hit at speed is a crash)', () => {
    const r = driveInto('trees');
    expect(r.passed).toBe(false);
    expect(r.maxImpact).toBeGreaterThan(9);
  });
  it('a rock stops the car', () => {
    const r = driveInto('rocks');
    expect(r.passed).toBe(false);
  });
});

/** The chicane's concrete blocks: driving straight through crashes. */
describe('chicane', () => {
  beforeAll(async () => {
    await initRapier();
  });
  it('driving straight into the blocks is a crash', async () => {
    const { Race } = await import('../src/game/race');
    const track = BUILTIN_TRACKS.find((t) => t.id === 'figure8')!;
    const race = new Race(buildTrack(track), { player: true, ai: null, car: getCar() });
    const p = race.cars[0];
    const chicaneSeg = race.route.entries.findIndex((e) => race.route.placements[e.pl].def.id === 'chicane');
    let crashedAt = -1;
    while (race.time < 12 && crashedAt < 0) {
      race.fixedStep({ throttle: p.vehicle.speed < 18 ? 1 : 0.3, brake: 0, steer: 0, handbrake: false });
      for (const e of race.events) if (e.type === 'crash') crashedAt = p.cp;
      race.events.length = 0;
    }
    race.dispose();
    expect(crashedAt).toBeGreaterThanOrEqual(chicaneSeg - 1);
    expect(crashedAt).toBeLessThanOrEqual(chicaneSeg);
  });
});
