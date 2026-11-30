import { Quaternion, Vector3 } from 'three';
import { PHYS_DT, TILE, WATER_Y } from '../core/constants';
import type { BuiltTrack } from '../track/builder';
import { cellKey } from '../track/layout';
import { Route, segAt } from '../track/route';
import { createPhysicsWorld, PhysicsWorld } from '../physics/world';
import { Controls, NO_CONTROLS, Vehicle } from '../physics/vehicle';
import { AIDriver, laneAssist, orientationFrom, trackSample } from './ai';
import type { DriverProfile } from './drivers';
import { hashString } from '../core/rng';
import type { CarConfig } from './cars';

export const COUNTDOWN = 3;
export const CRASH_PAUSE = 1.6;
/** Chassis velocity change (m/s in one step) that counts as a crash. */
export const IMPACT_LIMIT = 9;

export type CarKind = 'player' | 'ai';

export interface RaceCar {
  kind: CarKind;
  vehicle: Vehicle;
  ai?: AIDriver;
  /** last checkpoint (route segment) passed */
  cp: number;
  /** completed laps */
  lap: number;
  finished: boolean;
  finishTime: number;
  lapStart: number;
  lapTimes: number[];
  bestLap: number;
  sampleIdx: number;
  crashed: boolean;
  crashTimer: number;
  crashReason: string;
  crashes: number;
  /** failed attempts in a row at the same spot (route segment `failSeg`) */
  fails: number;
  failSeg: number;
  stuckTimer: number;
  /** time at each checkpoint, index = lap * segments + cp */
  cpTimes: number[];
  /** 'missed' when the car is on a later piece than allowed */
  hint: '' | 'missed' | 'wrong';
  /** for landing sounds */
  wasAirborne: number;
  /** previous pose for render interpolation */
  prevPos: Vector3;
  prevQuat: Quaternion;
}

export type RaceEvent =
  | { type: 'crash'; car: RaceCar; reason: string }
  | { type: 'respawn'; car: RaceCar }
  | { type: 'lap'; car: RaceCar; lapTime: number }
  | { type: 'finish'; car: RaceCar; time: number }
  | { type: 'checkpoint'; car: RaceCar; index: number }
  | { type: 'land'; car: RaceCar; strength: number }
  | { type: 'go' };

export interface RaceOptions {
  player: boolean;
  /** AI opponent: a driver profile or its id (old saves: 0..2), or null for none. */
  ai: DriverProfile | string | number | null;
  car: CarConfig;
  aiCar?: CarConfig;
}

/**
 * The race: physics world, cars, checkpoints, laps, crashes and respawns.
 * Has no rendering code, so the same class runs the automatic AI tests.
 */
export class Race {
  phys: PhysicsWorld;
  route: Route;
  cars: RaceCar[] = [];
  time = -COUNTDOWN;
  state: 'countdown' | 'running' | 'done' = 'countdown';
  events: RaceEvent[] = [];
  laps: number;
  /** Steering help for the player in loops and corkscrews. */
  assist = true;
  private acc = 0;

  constructor(public built: BuiltTrack, opts: RaceOptions) {
    if (!built.route) throw new Error('Track is not valid');
    this.route = built.route;
    this.laps = Math.max(1, built.track.laps);
    this.phys = createPhysicsWorld(built);
    const slots: { kind: CarKind; cfg: CarConfig; side: number }[] = [];
    if (opts.player) slots.push({ kind: 'player', cfg: opts.car, side: opts.ai !== null ? -1 : 0 });
    if (opts.ai !== null) slots.push({ kind: 'ai', cfg: opts.aiCar ?? opts.car, side: opts.player ? 1 : 0 });
    for (const s of slots) {
      const { pos, rot } = this.spawnPose(this.route.segStart[0] + 6, s.side * 2.6, s.cfg);
      const vehicle = new Vehicle(this.phys.world, s.cfg, pos, rot);
      vehicle.offroad = this.phys.offroad;
      vehicle.surfaceOf = this.phys.surfaceOf;
      const car: RaceCar = {
        kind: s.kind,
        vehicle,
        cp: 0,
        lap: 0,
        finished: false,
        finishTime: 0,
        lapStart: 0,
        lapTimes: [],
        bestLap: Infinity,
        sampleIdx: this.route.segStart[0] + 6,
        crashed: false,
        crashTimer: 0,
        crashReason: '',
        crashes: 0,
        fails: 0,
        failSeg: -1,
        stuckTimer: 0,
        cpTimes: [],
        hint: '',
        wasAirborne: 0,
        prevPos: pos.clone(),
        prevQuat: rot.clone(),
      };
      if (s.kind === 'ai') {
        car.ai = new AIDriver(this.route, opts.ai as DriverProfile | string | number, s.cfg.grip, hashString(built.track.id), s.cfg.looseGrip ?? 1);
        car.ai.resetTo(car.sampleIdx);
      }
      this.cars.push(car);
    }
  }

  get player(): RaceCar | undefined {
    return this.cars.find((c) => c.kind === 'player');
  }
  get opponent(): RaceCar | undefined {
    return this.cars.find((c) => c.kind === 'ai');
  }

  spawnPose(sampleIdx: number, lateral: number, cfg: CarConfig) {
    const S = this.route.samples;
    const s = S[sampleIdx % S.length];
    const rot = orientationFrom(s.t, s.up);
    const right = s.t.clone().cross(s.up).normalize();
    const clearance = cfg.size.h / 2 - 0.28 + cfg.suspRest + cfg.wheelRadius - 0.08;
    const pos = s.p.clone().addScaledVector(right, lateral).addScaledVector(s.up, clearance + 0.1);
    return { pos, rot };
  }

  /** Advance the race by real time dt (runs fixed physics steps). */
  update(dt: number, playerControls: Controls) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= PHYS_DT) {
      this.acc -= PHYS_DT;
      this.fixedStep(playerControls);
    }
  }

  /** Fraction between the last two physics steps, for smooth rendering. */
  get alpha() {
    return this.acc / PHYS_DT;
  }

  fixedStep(playerControls: Controls) {
    const dt = PHYS_DT;
    const prevTime = this.time;
    this.time += dt;
    if (this.state === 'countdown' && this.time >= 0) {
      this.state = 'running';
      this.events.push({ type: 'go' });
    }
    if (prevTime < 0 && this.time >= 0) this.time = 0;
    for (const car of this.cars) {
      car.prevPos.copy(car.vehicle.position);
      car.prevQuat.copy(car.vehicle.quaternion);
      let c: Controls = NO_CONTROLS;
      if (this.state === 'countdown') c = { ...NO_CONTROLS, brake: 0, handbrake: true };
      else if (car.crashed) c = NO_CONTROLS;
      // after the finish: roll to a stop (the brake pedal would start reversing once stopped)
      else if (car.finished) c = { throttle: 0, brake: car.vehicle.speed > 0.6 ? 0.3 : 0, steer: 0, handbrake: car.vehicle.speed <= 0.6 };
      else if (car.kind === 'player') {
        c = playerControls;
        // Driving aid (steering only, never position or speed): inside loops
        // and corkscrews it keeps the car in its lane; on the run-up it only
        // nudges the wheel while the player is not steering.
        const sm = this.route.samples[car.sampleIdx];
        if (sm.assist && car.vehicle.wheelsOnGround > 0 && this.assist) {
          car.sampleIdx = trackSample(this.route, car.vehicle.position, car.sampleIdx, 6, 12);
          const help = laneAssist(this.route, car.sampleIdx, car.vehicle);
          const free = 1 - Math.min(1, Math.abs(c.steer) / 0.35);
          const steer = sm.rigid ? help + c.steer * 0.35 : c.steer + help * 0.5 * free;
          c = { ...c, steer: Math.max(-1, Math.min(1, steer)) };
        }
      }
      else if (car.ai) {
        const others = this.cars.filter((o) => o !== car && !o.crashed).map((o) => ({ pos: o.vehicle.position, vel: o.vehicle.velocity }));
        c = car.ai.drive(car.vehicle, dt, others);
      }
      car.vehicle.update(dt, c);
    }
    this.phys.world.step();
    for (const car of this.cars) {
      car.vehicle.afterStep(dt);
      this.checkCar(car, dt);
    }
    if (this.state === 'running' && this.cars.length && this.cars.every((c) => c.finished)) this.state = 'done';
  }

  private checkCar(car: RaceCar, dt: number) {
    const v = car.vehicle;
    const pos = v.position;
    const n = this.route.entries.length;

    // airborne / landing
    const onGround = v.wheelsOnGround;
    if (onGround === 0) car.wasAirborne += dt;
    else {
      if (car.wasAirborne > 0.35) this.events.push({ type: 'land', car, strength: Math.min(1, car.wasAirborne / 1.2) });
      car.wasAirborne = 0;
    }

    if (car.crashed) {
      car.crashTimer -= dt;
      if (car.crashTimer <= 0) this.respawn(car);
      return;
    }
    if (this.state === 'countdown') return;

    // ---- checkpoints
    if (!car.finished) {
      car.sampleIdx = trackSample(this.route, pos, car.sampleIdx, 8, 30);
      const seg = segAt(this.route, pos.x, pos.z, pos.y);
      const nxt = (car.cp + 1) % n;
      car.hint = '';
      if (seg === nxt) {
        car.cp = seg;
        // got two pieces past the spot where it kept crashing: problem solved
        if (car.failSeg >= 0 && (seg - car.failSeg + n) % n === 2) {
          car.fails = 0;
          car.failSeg = -1;
        }
        car.cpTimes[car.lap * n + seg] = this.time;
        this.events.push({ type: 'checkpoint', car, index: car.lap * n + seg });
        if (seg === 0) {
          const lapTime = this.time - car.lapStart;
          car.lapTimes.push(lapTime);
          car.bestLap = Math.min(car.bestLap, lapTime);
          car.lapStart = this.time;
          car.lap++;
          if (car.lap >= this.laps) {
            car.finished = true;
            car.finishTime = this.time;
            this.events.push({ type: 'finish', car, time: this.time });
          } else this.events.push({ type: 'lap', car, lapTime });
        }
      } else if (seg >= 0 && seg !== car.cp) {
        const ahead = (seg - car.cp + n) % n;
        car.hint = ahead < n / 2 ? 'missed' : 'wrong';
      }
    }

    // ---- crashes
    const up = new Vector3(0, 1, 0).applyQuaternion(v.quaternion);
    let reason = '';
    const cell = cellKey(Math.floor(pos.x / TILE), Math.floor(pos.z / TILE));
    if (pos.y < WATER_Y - 0.2 && !this.built.chasmCells.has(cell)) reason = 'Splash!';
    else if (pos.y < -8) reason = 'Fell down!';
    else if (v.impact > IMPACT_LIMIT) reason = 'Crash!';
    else if (v.roofContact) reason = 'Crash!';
    // rolling back down a loop or corkscrew counts as falling off
    if (!reason && this.route.samples[car.sampleIdx].rigid && v.speed < -1.5) reason = 'Too slow!';
    if (!reason) {
      if (up.y < 0.3 && Math.abs(v.speed) < 2 && onGround < 2) car.stuckTimer += dt;
      else car.stuckTimer = Math.max(0, car.stuckTimer - dt);
      if (car.stuckTimer > 1.5) reason = 'Stuck!';
    }
    if (!reason && car.ai?.wantsReset) reason = 'Reset';
    if (reason) this.crash(car, reason);
  }

  crash(car: RaceCar, reason: string) {
    if (car.crashed || car.finished) return;
    car.crashed = true;
    car.crashes++;
    if (car.failSeg === car.cp) car.fails++;
    else {
      car.failSeg = car.cp;
      car.fails = 1;
    }
    car.crashReason = reason;
    car.crashTimer = reason === 'Reset' ? 0.5 : CRASH_PAUSE;
    this.events.push({ type: 'crash', car, reason });
  }

  /** Player presses R: back to the last checkpoint. */
  requestReset(car: RaceCar) {
    if (this.state !== 'running' || car.crashed || car.finished) return;
    this.crash(car, 'Reset');
  }

  /** Needs speed: a jump, a loop or a corkscrew. */
  private isStunt(seg: number) {
    const R = this.route;
    const e = R.entries[seg];
    const d = R.placements[e.pl].def;
    return !!d.ai?.minSpeed || (!!d.ai?.kicker && !e.reversed) || !!d.ai?.gap;
  }

  private segLength(seg: number) {
    const R = this.route;
    const a = R.segStart[seg];
    const b = seg + 1 < R.entries.length ? R.segStart[seg + 1] : R.samples.length;
    return (b - a) * 1.5;
  }

  private respawn(car: RaceCar) {
    const R = this.route;
    const n = R.entries.length;
    const defOf = (seg: number) => R.placements[R.entries[seg].pl].def;
    // AI stuck at the same spot again and again (too little run-up for a
    // jump, too slippery for its car...): put it past it so the race goes on
    if (car.kind === 'ai' && car.fails >= 3) {
      // the next safe, ordinary piece after the trouble spot (a stunt, its
      // landing, or any piece this car keeps failing on, e.g. on ice)
      let s2 = car.cp;
      for (let k = 1; k < Math.min(n, 8); k++) {
        const seg = (car.cp + k) % n;
        if (seg === 0) break; // never skip the finish line
        if (!this.isStunt(seg) && defOf(seg).safe) {
          s2 = seg;
          break;
        }
      }
      if (s2 !== car.cp) {
        car.fails = 0;
        car.failSeg = -1;
        this.placeAt(car, s2);
        return;
      }
    }
    // find a safe piece with enough run-up before the next stunt; after each
    // failed attempt at the same spot, start further back (more speed)
    const need = 75 + 55 * Math.max(0, car.fails - 1);
    let seg = car.cp;
    for (let k = 0; k < n; k++) {
      let ok = defOf(seg).safe;
      if (ok) {
        let dist = 0;
        for (let m = 0; m < n; m++) {
          const s2 = (seg + m) % n;
          if (m > 0 && this.isStunt(s2)) {
            if (dist < need) ok = false;
            break;
          }
          dist += this.segLength(s2);
          if (dist >= need) break;
        }
      }
      if (ok || seg === 0) break;
      seg = (seg - 1 + n) % n;
    }
    this.placeAt(car, seg);
  }

  /** Puts a car (standing still) on route segment `seg`, as if it had just passed that checkpoint. */
  private placeAt(car: RaceCar, seg: number) {
    const R = this.route;
    car.cp = seg;
    const idx = R.segStart[seg] + 2;
    // never drop a car on top of another one: move over if the spot is taken
    let lateral = 0;
    for (const side of [0, 2.6, -2.6]) {
      const p = this.spawnPose(idx, side, car.vehicle.cfg).pos;
      if (this.cars.every((o) => o === car || o.vehicle.position.distanceTo(p) > 2.4)) {
        lateral = side;
        break;
      }
    }
    const { pos, rot } = this.spawnPose(idx, lateral, car.vehicle.cfg);
    car.vehicle.reset(pos, rot);
    car.prevPos.copy(pos);
    car.prevQuat.copy(rot);
    car.sampleIdx = idx;
    car.ai?.resetTo(idx);
    car.crashed = false;
    car.stuckTimer = 0;
    car.hint = '';
    this.events.push({ type: 'respawn', car });
  }

  /** Distance driven along the circuit (for positions). */
  progressOf(car: RaceCar): number {
    if (car.finished) return 1e9 - car.finishTime;
    return car.lap * this.route.length + this.route.samples[car.sampleIdx].s + (car.cp === 0 && this.route.samples[car.sampleIdx].seg !== 0 ? -this.route.length : 0);
  }

  dispose() {
    this.phys.world.free();
  }
}
