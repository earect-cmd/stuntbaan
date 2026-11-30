import { beforeAll, describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { initRapier } from '../src/physics/rapier';
import { TrackTurtle } from '../src/track/turtle';
import { buildTrack } from '../src/track/builder';
import { BUILTIN_TRACKS } from '../src/track/tracks/index';
import { Race } from '../src/game/race';
import { getCar } from '../src/game/cars';
import { AIDriver } from '../src/game/ai';
import { getDriver } from '../src/game/drivers';
import { NO_CONTROLS, Vehicle } from '../src/physics/vehicle';
import { createPhysicsWorld } from '../src/physics/world';
import { THEME_ORDER } from '../src/track/themes';
import { createNewTrack, paintPiece, placePiece } from '../src/editor/editor';

beforeAll(async () => {
  await initRapier();
});

function solo(track: ReturnType<TrackTurtle['toTrack']>, driver: string, car: string) {
  const race = new Race(buildTrack(track), { player: false, ai: driver, car: getCar(car) });
  const c = race.cars[0];
  let crashes = 0;
  while (race.time < 400 && !c.finished) {
    race.fixedStep(NO_CONTROLS);
    for (const e of race.events) if (e.type === 'crash') crashes++;
    race.events.length = 0;
  }
  race.dispose();
  return { finished: c.finished, time: c.finishTime, crashes };
}

describe('road surfaces', () => {
  const ring = (s: number) => {
    const t = new TrackTurtle(6, 21, 0);
    t.add('start').surface(s).s(3).R(true).s(3).R().s(1).L().s(2).R(true).s(4).R(true).s(2).close();
    return t.toTrack({ id: 'surf' + s, name: 'surface ' + s, laps: 1 });
  };
  it('dirt is slower than asphalt and ice slower still; everyone finishes', () => {
    const a = solo(ring(0), 'sam', 'swift'), d = solo(ring(1), 'sam', 'swift'), i = solo(ring(2), 'sam', 'swift');
    for (const r of [a, d, i]) expect(r.finished).toBe(true);
    expect(d.time).toBeGreaterThan(a.time + 3);
    expect(i.time).toBeGreaterThan(d.time + 3);
  }, 120000);
  it('the rally car copes with ice better than a normal car', () => {
    const swift = solo(ring(2), 'sam', 'swift'), rally = solo(ring(2), 'sam', 'rally');
    expect(rally.time).toBeLessThan(swift.time);
  }, 120000);
  it('editor: paint a road dirt or ice; stunts stay asphalt', () => {
    const t = createNewTrack();
    placePiece(t, 'straight', 10, 10, 0);
    expect(paintPiece(t, 10, 10, 1)).toBe(true);
    expect(t.pieces.find((p) => p[0] === 'straight')![5]).toBe(1);
    placePiece(t, 'loop', 12, 12, 0);
    expect(paintPiece(t, 12, 12, 2)).toBe(false);
    // replacing a dirt piece with one running the same way keeps the dirt
    placePiece(t, 'curve', 10, 10, 0);
    expect(t.pieces.find((p) => p[0] === 'curve')![5]).toBe(1);
  });
});

describe('landscapes', () => {
  for (const theme of THEME_ORDER) {
    it(`${theme}: builds trees and buildings, and a building is solid`, () => {
      const base = BUILTIN_TRACKS.find((t) => t.id === 'meadow')!;
      const b = buildTrack({ ...base, id: 'theme-' + theme, theme });
      expect(b.scenery.trees.length).toBeGreaterThan(20);
      expect(b.scenery.buildings.length).toBeGreaterThan(2);
      // drive at the first building: the car must not pass through it
      const phys = createPhysicsWorld(b);
      const bd = b.scenery.buildings[0];
      const car = new Vehicle(phys.world, getCar(), new Vector3(bd.x, bd.y + 2, bd.z + 25), new Quaternion());
      phys.world.step();
      car.body.setLinvel({ x: 0, y: 0, z: -15 }, true);
      for (let i = 0; i < 360; i++) {
        car.update(1 / 120, { throttle: 0.5, brake: 0, steer: 0, handbrake: false });
        phys.world.step();
        car.afterStep(1 / 120);
      }
      expect(car.position.z).toBeGreaterThan(bd.z - 2);
      phys.world.free();
    });
  }
});

describe('two cars on the road', () => {
  it('a fast opponent passes a slow car and both finish (they can touch)', () => {
    const track = BUILTIN_TRACKS.find((t) => t.id === 'meadow')!;
    const slow = getDriver('clara'), fast = getDriver('ace');
    const race = new Race(buildTrack(track), { player: true, ai: fast, car: getCar(slow.car), aiCar: getCar(fast.car) });
    const pl = race.player!, ai = race.opponent!;
    const drv = new AIDriver(race.route, slow, getCar(slow.car).grip, 7);
    drv.resetTo(pl.sampleIdx);
    let was = false;
    while (race.time < 300 && !(pl.finished && ai.finished)) {
      if (pl.crashed) was = true;
      else if (was) {
        was = false;
        drv.resetTo(pl.sampleIdx);
      }
      race.fixedStep(race.state === 'running' && !pl.crashed ? drv.drive(pl.vehicle, 1 / 120, [{ pos: ai.vehicle.position, vel: ai.vehicle.velocity }]) : NO_CONTROLS);
      race.events.length = 0;
    }
    race.dispose();
    expect(pl.finished && ai.finished).toBe(true);
    expect(ai.finishTime).toBeLessThan(pl.finishTime);
    expect(ai.crashes).toBeLessThanOrEqual(1);
  }, 120000);
});
