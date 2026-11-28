import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../src/physics/rapier';
import { BUILTIN_TRACKS } from '../src/track/tracks/index';
import { buildTrack } from '../src/track/builder';
import { Race } from '../src/game/race';
import { getCar } from '../src/game/cars';
import { NO_CONTROLS } from '../src/physics/vehicle';
import type { Difficulty } from '../src/game/ai';

/**
 * The automatic proof that every built-in circuit can be completed: the AI
 * drives a full race with the same physics as the player.
 */
function runAI(trackId: string, difficulty: Difficulty) {
  const track = BUILTIN_TRACKS.find((t) => t.id === trackId)!;
  const race = new Race(buildTrack(track, { visuals: false }), { player: false, ai: difficulty, car: getCar() });
  const car = race.cars[0];
  let crashes = 0;
  while (race.time < 360 && !car.finished) {
    race.fixedStep(NO_CONTROLS);
    for (const e of race.events) if (e.type === 'crash') crashes++;
    race.events.length = 0;
  }
  const result = { finished: car.finished, time: car.finishTime, crashes, laps: car.lapTimes.length };
  race.dispose();
  return result;
}

describe('AI completes every built-in circuit', () => {
  beforeAll(async () => {
    await initRapier();
  });
  for (const t of BUILTIN_TRACKS) {
    for (const d of [2, 0] as Difficulty[]) {
      it(`${t.name} (${['easy', 'medium', 'hard'][d]})`, () => {
        const r = runAI(t.id, d);
        expect(r.finished).toBe(true);
        expect(r.laps).toBe(t.laps);
        expect(r.crashes).toBeLessThanOrEqual(1);
      }, 120000);
    }
  }
});

/** Physics rules from the brief: too slow in a loop = fall off; a fast, straight run makes it. */
describe('loop physics', () => {
  beforeAll(async () => {
    await initRapier();
  });
  function loopRun(cap: number, coastInLoop: boolean) {
    const track = BUILTIN_TRACKS.find((t) => t.id === 'lake')!;
    const race = new Race(buildTrack(track, { visuals: false }), { player: true, ai: null, car: getCar() });
    const p = race.cars[0];
    const loopSeg = race.route.entries.findIndex((e) => race.route.placements[e.pl].def.id === 'loop');
    let crashed = false, passed = false;
    while (race.time < 25 && !crashed && !passed) {
      const inLoop = p.cp >= loopSeg - 1;
      race.fixedStep({ throttle: coastInLoop && inLoop ? 0 : p.vehicle.speed < cap ? 1 : 0, brake: 0, steer: 0, handbrake: false });
      for (const e of race.events) if (e.type === 'crash') crashed = true;
      race.events.length = 0;
      if (p.cp >= loopSeg + 1) passed = true;
    }
    race.dispose();
    return { crashed, passed };
  }
  it('falls off when entering too slowly', () => {
    expect(loopRun(19, true).crashed).toBe(true);
  });
  it('makes it at speed without steering (driving aid)', () => {
    const r = loopRun(26, false);
    expect(r.passed).toBe(true);
    expect(r.crashed).toBe(false);
  });
});
