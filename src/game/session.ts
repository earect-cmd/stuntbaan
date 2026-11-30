import { Quaternion, Vector3 } from 'three';
import type { GameRenderer } from '../render/scene';
import type { Sound } from '../audio/sound';
import type { Input } from '../input/input';
import type { Settings } from '../storage/db';
import { getBest, getGhost, saveBest, saveGhost } from '../storage/db';
import type { TrackData } from '../track/types';
import { BuiltTrack, buildTrack } from '../track/builder';
import { buildTrackVisuals } from '../render/trackMesh';
import { getTheme } from '../track/themes';
import { CarModel } from '../render/carMesh';
import { CameraRig } from '../render/cameras';
import { Race, RaceCar } from './race';
import { GhostData, GhostPlayer, GhostRecorder } from './ghost';
import { trackSample } from './ai';
import { getDriver } from './drivers';
import { portraitURL } from '../ui/portrait';
import { getCar, CarConfig } from './cars';
import { segAt } from '../track/route';
import { Hud } from '../ui/hud';
import { isTouchDevice } from '../input/input';

export interface AppContext {
  renderer: GameRenderer;
  sound: Sound;
  input: Input;
  settings: Settings;
  ui: HTMLElement;
  saveSettings(): void;
}

export interface RaceSetup {
  track: TrackData;
  /** opponent id (drivers.ts) or null */
  ai: string | null;
  /** player's car id; defaults to the one in the settings */
  car?: string;
  ghost: boolean;
  testDrive?: boolean;
}

export interface RaceResult {
  finished: boolean;
  time: number;
  bestLap: number;
  previousBest?: number;
  newRecord: boolean;
  aiTime?: number;
  aiFinished?: boolean;
  position: number;
  ghost?: GhostData;
  crashes: number;
}

/** Follows a ghost replay around the circuit for positions / gaps. */
class GhostTracker {
  idx = 0;
  cp = 0;
  lap = 0;
  cpTimes: number[] = [];
  done = false;
  constructor(private race: Race) {
    this.idx = race.route.segStart[0] + 6;
  }
  update(p: Vector3, t: number) {
    const R = this.race.route;
    const n = R.entries.length;
    this.idx = trackSample(R, p, this.idx, 10, 40);
    const seg = segAt(R, p.x, p.z, p.y);
    if (!this.done && seg === (this.cp + 1) % n) {
      this.cp = seg;
      this.cpTimes[this.lap * n + seg] = t;
      if (seg === 0) {
        this.lap++;
        if (this.lap >= this.race.laps) this.done = true;
      }
    }
  }
  progress() {
    return this.lap * this.race.route.length + this.race.route.samples[this.idx].s + (this.cp === 0 && this.race.route.samples[this.idx].seg !== 0 ? -this.race.route.length : 0);
  }
}

/** One race in the browser: builds the world, runs physics + rendering + HUD. */
export class RaceSession {
  built!: BuiltTrack;
  race!: Race;
  private player!: RaceCar;
  private models: { car: RaceCar; model: CarModel; engine: number }[] = [];
  private ghostModel: CarModel | null = null;
  private ghostPlayer: GhostPlayer | null = null;
  private ghostTracker: GhostTracker | null = null;
  private recorder = new GhostRecorder();
  private cams!: CameraRig;
  private hud!: Hud;
  paused = false;
  private lastCount = 4;
  private finishShownAt = -1;
  private bestTime: number | undefined;
  private carCfg: CarConfig = getCar();
  private oppName = 'AI';
  onFinish: (r: RaceResult) => void = () => {};
  onPause: () => void = () => {};
  private disposed = false;

  constructor(private app: AppContext, public setup: RaceSetup) {}

  async start() {
    const { renderer, sound, input, settings } = this.app;
    this.built = buildTrack(this.setup.track);
    if (!this.built.route) throw new Error('Track is not valid');
    this.carCfg = getCar(this.setup.car ?? settings.car);
    const driver = this.setup.ai !== null ? getDriver(this.setup.ai) : null;
    let aiCar = driver ? getCar(driver.car) : undefined;
    // same car as the player? paint the opponent's differently
    if (aiCar && aiCar.id === this.carCfg.id) aiCar = { ...aiCar, color: '#8ecae6', accent: '#2f3245' };
    if (driver) this.oppName = driver.short;
    this.race = new Race(this.built, { player: true, ai: driver, car: this.carCfg, aiCar });
    this.player = this.race.player!;
    this.race.assist = settings.assist !== false;
    renderer.clearWorld();
    renderer.setTheme(getTheme(this.setup.track.theme));
    renderer.world.add(buildTrackVisuals(this.built, renderer.quality));
    const shadows = renderer.quality === 'high';
    for (const car of this.race.cars) {
      const cfg = car.vehicle.cfg;
      const model = new CarModel(cfg, { shadows });
      renderer.world.add(model.group);
      const engine = sound.addEngine(car.kind === 'player' ? 1 : 0.6);
      this.models.push({ car, model, engine });
    }
    if (this.setup.ghost) {
      const g = await getGhost(this.setup.track.id);
      if (g && g.frames.length > 14) {
        this.ghostPlayer = new GhostPlayer(g);
        const gcar = getCar(g.car);
        this.ghostModel = new CarModel({ ...gcar, color: '#bfe6ff', accent: '#ffffff' }, { ghost: true });
        this.ghostModel.placeWheelsStatic(gcar);
        renderer.world.add(this.ghostModel.group);
        this.ghostTracker = new GhostTracker(this.race);
      }
    }
    this.bestTime = (await getBest(this.setup.track.id))?.time;
    this.cams = new CameraRig(renderer.camera, this.race.route);
    this.cams.mode = settings.camera;
    this.hud = new Hud(this.app.ui, {
      laps: this.race.laps,
      opponents: [this.setup.ai !== null ? this.oppName : null, this.ghostPlayer ? 'Ghost' : null].filter(Boolean) as string[],
      portraits: this.setup.ai !== null ? { [this.oppName]: portraitURL(getDriver(this.setup.ai), 64) } : undefined,
      onCamera: () => this.cycleCamera(),
      onPause: () => this.pause(),
      onSound: () => this.toggleSound(),
      sound: settings.sound,
    });
    this.hud.setBest(this.bestTime);
    if (isTouchDevice() || settings.control === 'tilt') this.hud.root.classList.add('has-touch');
    const S = this.race.route.samples;
    this.hud.setMap(
      S.filter((_, i) => i % 3 === 0).map((s) => ({ x: s.p.x, z: s.p.z })),
      { x: S[this.race.route.segStart[0]].p.x, z: S[this.race.route.segStart[0]].p.z },
    );
    if (isTouchDevice() || settings.control === 'tilt') input.attachTouch(this.hud.root);
    input.onAction = (a) => {
      if (a === 'camera') this.cycleCamera();
      if (a === 'reset') this.race.requestReset(this.player);
      if (a === 'pause') (this.paused ? this.resume() : this.pause());
      if (a === 'sound') this.toggleSound();
    };
    this.frame(0);
  }

  private cycleCamera() {
    this.cams.next();
    this.hud.flash(['Chase camera', 'Bumper camera', 'Trackside camera'][this.cams.mode]);
  }

  private toggleSound() {
    const s = this.app.settings;
    s.sound = !s.sound;
    this.app.sound.setEnabled(s.sound);
    this.app.saveSettings();
    this.hud.setSound(s.sound);
  }

  pause() {
    if (this.paused || this.race.state === 'done' || this.finishShownAt >= 0) return;
    this.paused = true;
    this.app.sound.quiet();
    this.onPause();
  }

  resume() {
    this.paused = false;
  }

  frame(dt: number) {
    if (this.disposed) return;
    const { renderer, sound, input } = this.app;
    const controls = input.read(dt);
    if (!this.paused) {
      this.race.update(dt, controls);
      this.handleEvents();
    }
    const race = this.race;
    // countdown beeps
    if (race.state === 'countdown') {
      const c = Math.ceil(-race.time);
      if (c < this.lastCount && c >= 1) {
        sound.beep(false);
        this.hud.center(String(c));
      }
      this.lastCount = c;
    }
    // poses (interpolated between physics steps)
    const a = this.paused ? 1 : race.alpha;
    for (const m of this.models) {
      const v = m.car.vehicle;
      const p = m.car.prevPos.clone().lerp(v.position, a);
      const q = m.car.prevQuat.clone().slerp(v.quaternion, a);
      const wheels = v.wheels.map((w) => {
        const local = w.local.clone();
        local.y -= w.length;
        return { local, steer: w.steer, spin: w.spin };
      });
      m.model.setPose(p, q, wheels);
      if (!this.paused) {
        const dist = m.car === this.player ? 1 : Math.max(0, 1 - p.distanceTo(this.player.vehicle.position) / 120);
        sound.setEngine(m.engine, m.car.crashed ? 0 : v.rpm, v.throttleIn, dist);
      }
    }
    // ghost
    if (this.ghostPlayer && this.ghostModel) {
      const gp = new Vector3(), gq = new Quaternion();
      const t = Math.max(0, race.time);
      const alive = this.ghostPlayer.sample(t, gp, gq);
      this.ghostModel.group.visible = alive || t < this.ghostPlayer.data.time + 2;
      this.ghostModel.setPose(gp, gq);
      if (race.state !== 'countdown') this.ghostTracker!.update(gp, t);
    }
    // record own run for a ghost
    const pv = this.player.vehicle;
    if (race.state === 'running' && !this.player.finished) this.recorder.record(race.time, pv.position, pv.quaternion);

    // minimap
    const dots: { x: number; z: number; color: string; me?: boolean; faint?: boolean }[] = [];
    for (const m of this.models) {
      const gp = m.model.group.position;
      dots.push({ x: gp.x, z: gp.z, color: m.car.vehicle.cfg.color, me: m.car === this.player });
    }
    if (this.ghostModel?.group.visible) dots.push({ x: this.ghostModel.group.position.x, z: this.ghostModel.group.position.z, color: '#bfe6ff', faint: true });
    this.hud.updateMap(dots);

    // camera
    const pm = this.models.find((m) => m.car === this.player)!.model.group;
    const sm = race.route.samples[this.player.sampleIdx];
    // the road's normal under the car (when the car is on or just above the road)
    const onRoad = !sm.air && sm.p.distanceTo(pm.position) < 7 && pv.wheelsOnGround > 0;
    this.cams.update(dt, pm.position, pm.quaternion, pv.velocity, sm.s, this.player.crashed, onRoad ? sm.up : null, sm.rigid);
    renderer.followShadow(pm.position);
    renderer.render();

    if (!this.paused) {
      sound.setSkid(pv.wheelsOnGround > 0 ? pv.skid : 0, Math.abs(pv.speed));
      sound.setWind(pv.velocity.length());
    }
    this.updateHud();
  }

  private updateHud() {
    const race = this.race;
    const p = this.player;
    const n = race.route.entries.length;
    const t = Math.max(0, race.time);
    this.hud.update({
      speed: Math.abs(p.vehicle.speed) * 3.6,
      rpm: p.vehicle.rpm / p.vehicle.cfg.maxRpm,
      gear: p.vehicle.gear,
      time: p.finished ? p.finishTime : t,
      lap: Math.min(race.laps, p.lap + 1),
      lapTime: p.finished ? p.lapTimes[p.lapTimes.length - 1] ?? 0 : t - p.lapStart,
      hint: p.crashed ? '' : p.hint,
    });
    // opponents: position + gap at the last common checkpoint
    const mine = race.progressOf(p);
    const opp: { name: string; ahead: boolean; gap: number | null }[] = [];
    const lastIdx = p.lap * n + p.cp;
    const gapAt = (times: number[]) => {
      for (let i = lastIdx; i >= Math.max(0, lastIdx - 3); i--) {
        if (p.cpTimes[i] !== undefined && times[i] !== undefined) return p.cpTimes[i] - times[i];
      }
      return null;
    };
    const ai = race.opponent;
    if (ai) opp.push({ name: this.oppName, ahead: race.progressOf(ai) > mine, gap: gapAt(ai.cpTimes) });
    if (this.ghostTracker) opp.push({ name: 'Ghost', ahead: this.ghostTracker.progress() > mine && !p.finished, gap: gapAt(this.ghostTracker.cpTimes) });
    this.hud.setOpponents(opp);
  }

  private handleEvents() {
    const { sound } = this.app;
    for (const e of this.race.events) {
      switch (e.type) {
        case 'go':
          sound.beep(true);
          this.hud.center('GO!', 900);
          break;
        case 'crash':
          if (e.car === this.player) {
            if (e.reason === 'Splash!') sound.splash();
            else if (e.reason !== 'Reset') sound.crash();
            if (e.reason !== 'Reset') this.hud.center(e.reason, 1500);
          }
          break;
        case 'land':
          if (e.car === this.player) sound.thump(0.3 + e.strength * 0.6);
          break;
        case 'lap':
          if (e.car === this.player) {
            sound.chime();
            this.hud.center(this.player.lap + 1 === this.race.laps ? 'Final lap!' : `Lap ${this.player.lap + 1}`, 1200);
            this.hud.flash(`Lap ${this.hud.fmt(e.lapTime)}`);
          }
          break;
        case 'checkpoint':
          break;
        case 'finish':
          if (e.car === this.player) {
            sound.chime();
            this.hud.center('Finish!', 2000);
            this.finishShownAt = this.race.time;
            window.setTimeout(() => this.finish(), 2200);
          }
          break;
      }
    }
    this.race.events.length = 0;
  }

  private async finish() {
    if (this.disposed) return;
    const p = this.player;
    const time = p.finishTime;
    const prev = this.bestTime;
    const newRecord = prev === undefined || time < prev;
    if (newRecord) await saveBest({ trackId: this.setup.track.id, time, lap: p.bestLap });
    const ai = this.race.opponent;
    const ghost = this.recorder.finish(this.setup.track.id, time, this.carCfg.id);
    const position = ai && ai.finished && ai.finishTime < time ? 2 : 1;
    this.onFinish({
      finished: true,
      time,
      bestLap: p.bestLap,
      previousBest: prev,
      newRecord,
      aiFinished: ai?.finished,
      aiTime: ai?.finished ? ai.finishTime : undefined,
      position,
      ghost,
      crashes: p.crashes,
    });
  }

  static async storeGhost(g: GhostData) {
    await saveGhost(g);
  }

  dispose() {
    this.disposed = true;
    this.app.input.detachTouch();
    this.app.input.onAction = () => {};
    this.app.sound.stopEngines();
    this.hud?.dispose();
    for (const m of this.models) m.model.dispose();
    this.ghostModel?.dispose();
    this.race?.dispose();
  }
}
