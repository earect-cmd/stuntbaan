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
