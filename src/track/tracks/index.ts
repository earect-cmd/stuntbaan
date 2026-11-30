import { TrackTurtle } from '../turtle';
import type { TrackData } from '../types';

/**
 * Built-in circuits, from easy to hard. They are written as driving
 * directions with the TrackTurtle and converted to normal track JSON.
 * Every one of them is driven by the AI in the automatic tests.
 */

function meadow(): TrackData {
  const t = new TrackTurtle(6, 21, 0);
  t.add('start').s(3).R(true).s(3).R().s(1).L().s(2).R(true).s(4).R(true).s(2).close();
  return t.toTrack({ id: 'meadow', name: 'Meadow Ring', laps: 2, difficulty: 1 });
}

function hills(): TrackData {
  const t = new TrackTurtle(5, 22, 0);
  t.add('start').s(2).up().s(2).R().s(1).up(true).add('elevated').add('elevated').R().add('elevated').down(true).down().s(1);
  t.R().add('bridge').s(1).close();
  return t.toTrack({ id: 'hills', name: 'Hilltop Run', laps: 2, difficulty: 2, hills: [] });
}

function figure8(): TrackData {
  // the raised road crosses the start straight on a bridge (cell 10,17)
  const t = new TrackTurtle(10, 20, 0);
  t.add('start').s(1).add('chicane').s(3).R().s(2).R().s(2).R().up(true).add('elevated').add('elevated').add('elevated').down(true).close();
  return t.toTrack({ id: 'figure8', name: 'Figure Eight', laps: 2, difficulty: 2 });
}

function desert(): TrackData {
  const t = new TrackTurtle(5, 22, 0);
  t.add('start').s(2).surface(1).s(2).surface(0).add('bank', { turn: 'R' }).surface(1).s(1).add('tunnel').surface(0).s(2).jump('gapc').s(1).R();
  t.surface(1).add('halfpipe').s(1).surface(0).add('chicane').R().close();
  return t.toTrack({ id: 'dust', name: 'Dust Devil', laps: 2, difficulty: 3, theme: 'desert' });
}

function winter(): TrackData {
  const t = new TrackTurtle(5, 23, 0);
  t.add('start').s(1).surface(2).s(2).surface(0).add('bank', { turn: 'R' }).s(1).add('tunnel').s(2).add('loop').s(2);
  t.surface(2).R(true).s(1).add('halfpipe').surface(0).s(1).R().close();
  return t.toTrack({ id: 'frozen', name: 'Frozen Pass', laps: 2, difficulty: 4, theme: 'winter' });
}

function canyon(): TrackData {
  const t = new TrackTurtle(5, 22, 0);
  t.add('start').s(3).jump('gapw').s(1).R(true).s(3).R().s(2).jump('gapc').s(2).R(true).close();
  return t.toTrack({ id: 'canyon', name: 'Splash Canyon', laps: 2, difficulty: 3, theme: 'desert' });
}

function lake(): TrackData {
  const t = new TrackTurtle(6, 22, 0);
  t.add('start').s(3).add('loop').s(2).R(true).s(3).jump('gapw').s(2).R(true).close();
  return t.toTrack({ id: 'lake', name: 'Loop Lagoon', laps: 2, difficulty: 3 });
}

function twister(): TrackData {
  const t = new TrackTurtle(5, 23, 0);
  t.add('start').s(3).add('cork').s(2).R().s(3).add('loop').s(3).R().s(1).up().s(1).down().s(2).R().close();
  return t.toTrack({ id: 'twister', name: 'Twister', laps: 2, difficulty: 4, theme: 'autumn' });
}

function grand(): TrackData {
  const t = new TrackTurtle(4, 26, 0);
  t.add('start').s(3).add('loop').s(2).up().add('elevated').down(true).s(1).R(true).s(3).jump('gapw').s(3).R().s(2).add('corkl').s(3).R(true).s(4).jump('gapc').s(2).close();
  return t.toTrack({ id: 'grand', name: 'Grand Stunt Tour', laps: 1, difficulty: 5 });
}

export const BUILTIN_TRACKS: TrackData[] = [meadow(), hills(), figure8(), canyon(), desert(), lake(), winter(), twister(), grand()];
