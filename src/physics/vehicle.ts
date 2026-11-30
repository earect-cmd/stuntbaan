import type RAPIER_T from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { GRAVITY, GROUP_CAR, GROUP_QUERY_WORLD, GROUP_WHEEL } from '../core/constants';
import type { CarConfig } from '../game/cars';
import { RAPIER } from './rapier';
import { SURFACE_ROLL, surfaceGrip } from '../core/surfaces';

export interface Controls {
  /** 0..1 */
  throttle: number;
  /** 0..1, also reverse when stopped */
  brake: number;
  /** -1 (left) .. 1 (right) */
  steer: number;
  handbrake: boolean;
}

export const NO_CONTROLS: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };

export interface WheelState {
  local: Vector3;
  front: boolean;
  contact: boolean;
  compression: number;
  steer: number;
  spin: number;
  /** current suspension length from mount to wheel centre */
  length: number;
  onRoad: boolean;
  /** road surface under the wheel (0 asphalt, 1 dirt, 2 ice; -1 grass) */
  surface: number;
  slip: number;
}

const _v = new Vector3();
/** Scratch objects for afterStep(). */
const A = { exp: new Vector3(), dv: new Vector3(), inv: new Quaternion(), up: new Vector3() };
/** Share of tyre grip the brakes may always use, also while cornering (ABS). */
const BRAKE_SHARE = 0.65;
/** Scratch objects reused every physics step. */
const S = {
  pos: new Vector3(), q: new Quaternion(), lin: new Vector3(), ang: new Vector3(), com: new Vector3(),
  up: new Vector3(), fwd: new Vector3(), right: new Vector3(), down: new Vector3(), mount: new Vector3(),
  n: new Vector3(), pv: new Vector3(), cp: new Vector3(), wf: new Vector3(), lat: new Vector3(),
  vc: new Vector3(), app: new Vector3(), imp: new Vector3(), tmp: new Vector3(),
};

/**
 * Raycast vehicle: a single rigid box for the body, and four rays as wheels.
 * Each step every wheel casts a ray along the car's "down" direction, applies
 * a spring force and tyre forces at the contact point. Because the rays follow
 * the car, it can drive upside down through loops when it is fast enough.
 */
export class Vehicle {
  body: RAPIER_T.RigidBody;
  collider: RAPIER_T.Collider;
  wheels: WheelState[] = [];
  steer = 0;
  /** forward speed (m/s, negative = reversing) */
  speed = 0;
  rpm = 900;
  gear = 1;
  throttleIn = 0;
  airTime = 0;
  /** total slip of all wheels, for tyre sounds */
  skid = 0;
  /** chassis velocity change caused by collisions in the last step */
  impact = 0;
  /** last collision velocity change in the car frame (debug) */
  impactVec = new Vector3();
  /** True while the chassis touches something with its roof. */
  roofContact = false;
  private appliedImpulse = new Vector3();
  private readonly pos = new Vector3();
  private readonly rot = new Quaternion();
  private readonly vel = new Vector3();
  /** wheels touching the ground after the last update() */
  private contacts = 0;
  private velBefore = new Vector3();
  /** Collider handles that count as grass / off-road for the tyres (terrain, rocks, trees). */
  offroad = new Set<number>();
  /** Track collider handle -> road surface. */
  surfaceOf = new Map<number, number>();
  private ray: RAPIER_T.Ray;
  private mountY: number;

  constructor(private world: RAPIER_T.World, public cfg: CarConfig, pos: Vector3, rot: Quaternion) {
    const R = RAPIER();
    const bd = R.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
      .setCanSleep(false)
      .setCcdEnabled(false)
      .setAngularDamping(0.25)
      .setLinearDamping(0.0);
    this.body = world.createRigidBody(bd);
    const { w, h, l } = cfg.size;
    const m = cfg.mass;
    const inertia = {
      x: (m / 12) * (h * h + l * l) * 1.6,
      y: (m / 12) * (w * w + l * l) * 1.1,
      z: (m / 12) * (w * w + h * h) * 1.3,
    };
    // The collision shape is a box with chamfered bumpers (shorter at the
    // bottom) so the car does not dig into the rising road of a loop.
    const top = h / 2, bot = -h / 2 + 0.24, mid = bot + 0.22;
    const lt = l / 2 - 0.2, lb = cfg.wheelBase / 2 + 0.1;
    const pts: number[] = [];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        pts.push((sx * w) / 2, top, sz * lt);
        pts.push((sx * w) / 2, mid, sz * lt);
        pts.push((sx * w) / 2, bot, sz * lb);
      }
    const cd = R.ColliderDesc.convexHull(new Float32Array(pts))!
      .setMassProperties(m, { x: 0, y: cfg.comY, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 })
      .setFriction(0.1)
      .setRestitution(0.05)
      .setCollisionGroups(GROUP_CAR);
    this.collider = world.createCollider(cd, this.body);
    this.mountY = -h / 2 + 0.28;
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    // Wheel spheres hit rocks and tree trunks (the wheel rays ignore them,
    // otherwise a wheel would simply "climb" onto a rock and launch the car).
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const wd = R.ColliderDesc.ball(cfg.wheelRadius)
          .setTranslation((sx * cfg.track) / 2, this.mountY - cfg.suspRest + 0.1, (sz * cfg.wheelBase) / 2)
          .setDensity(0)
          .setFriction(0.3)
          .setCollisionGroups(GROUP_WHEEL);
        world.createCollider(wd, this.body);
      }
    const hx = cfg.track / 2, hz = cfg.wheelBase / 2;
    for (const [x, z, front] of [
      [-hx, -hz, true],
      [hx, -hz, true],
      [-hx, hz, false],
      [hx, hz, false],
    ] as const) {
      this.wheels.push({
        local: new Vector3(x, this.mountY, z),
        front,
        contact: false,
        compression: 0,
        steer: 0,
        spin: 0,
        length: cfg.suspRest,
        onRoad: true,
        surface: 0,
        slip: 0,
      });
    }
    this.syncPose();
  }

  /**
   * Pose after the last physics step. These are shared objects, refreshed by
   * syncPose() (after every world step and on reset): read them, never modify.
   */
  get position(): Vector3 {
    return this.pos;
  }
  get quaternion(): Quaternion {
    return this.rot;
  }
  get velocity(): Vector3 {
    return this.vel;
  }
  get wheelsOnGround(): number {
    return this.contacts;
  }

  /** Reads the body's pose from the physics engine (once per step). */
  syncPose() {
    const t = this.body.translation(), r = this.body.rotation(), v = this.body.linvel();
    this.pos.set(t.x, t.y, t.z);
    this.rot.set(r.x, r.y, r.z, r.w);
    this.vel.set(v.x, v.y, v.z);
  }

  reset(pos: Vector3, rot: Quaternion) {
    this.body.setTranslation({ x: pos.x, y: pos.y, z: pos.z }, true);
    this.body.setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.syncPose();
    this.contacts = 0;
    this.steer = 0;
    this.speed = 0;
    this.airTime = 0;
    this.impact = 0;
    for (const w of this.wheels) {
      w.contact = false;
      w.compression = 0;
      w.length = this.cfg.suspRest;
    }
  }

  /** Apply wheel, engine and aero forces for one step. Call before world.step(). */
  update(dt: number, c: Controls) {
    const cfg = this.cfg;
    const body = this.body;
    const t = body.translation();
    const r = body.rotation();
    // scratch objects: no allocations per step (avoids garbage-collector hiccups)
    const pos = S.pos.set(t.x, t.y, t.z);
    const q = S.q.set(r.x, r.y, r.z, r.w);
    const lv = body.linvel(), av = body.angvel();
    const lin = S.lin.set(lv.x, lv.y, lv.z);
    const ang = S.ang.set(av.x, av.y, av.z);
    const comW = body.worldCom();
    const com = S.com.set(comW.x, comW.y, comW.z);
    const up = S.up.set(0, 1, 0).applyQuaternion(q);
    const fwd = S.fwd.set(0, 0, -1).applyQuaternion(q);
    const right = S.right.set(1, 0, 0).applyQuaternion(q);
    this.velBefore.copy(lin);
    this.appliedImpulse.set(0, 0, 0);

    const speed = lin.dot(fwd);
    this.speed = speed;
    const absV = Math.abs(speed);

    // ---- steering
    const target = c.steer * cfg.steerMax / (1 + absV / 16);
    const rate = 2.6 * dt;
    this.steer += Math.max(-rate, Math.min(rate, target - this.steer));

    // ---- engine / brake logic
    let drive = 0;
    let brake = 0;
    if (c.throttle > 0) {
      if (speed < -0.6) brake = c.throttle;
      else drive = c.throttle * Math.min(cfg.maxDriveForce, cfg.power / Math.max(absV, 1));
    }
    if (c.brake > 0) {
      if (speed > 0.6) brake = Math.max(brake, c.brake);
      else if (c.throttle === 0 && speed > -cfg.reverseSpeed) drive = -c.brake * cfg.maxDriveForce * 0.45;
    }
    this.throttleIn = Math.max(c.throttle, drive < 0 ? c.brake : 0);

    const meff = cfg.mass / 4;
    let contacts = 0;
    let skid = 0;
    const down = S.down.copy(up).negate();
    const ray = this.ray;
    const rayLen = cfg.suspRest + cfg.wheelRadius;
    for (const w of this.wheels) {
      const mount = S.mount.copy(w.local).applyQuaternion(q).add(pos);
      ray.origin.x = mount.x;
      ray.origin.y = mount.y;
      ray.origin.z = mount.z;
      ray.dir.x = down.x;
      ray.dir.y = down.y;
      ray.dir.z = down.z;
      const hit = this.world.castRayAndGetNormal(ray, rayLen, true, undefined, GROUP_QUERY_WORLD, undefined, body);
      w.steer = w.front ? this.steer : 0;
      if (!hit) {
        w.contact = false;
        w.compression = 0;
        w.length = Math.min(cfg.suspRest, w.length + dt * 3);
        w.slip = 0;
        w.spin += (speed / cfg.wheelRadius) * dt * 0.98;
        continue;
      }
      contacts++;
      w.contact = true;
      w.onRoad = !this.offroad.has(hit.collider.handle);
      w.surface = w.onRoad ? (this.surfaceOf.get(hit.collider.handle) ?? 0) : -1;
      const toi = hit.timeOfImpact;
      const n = S.n.set(hit.normal.x, hit.normal.y, hit.normal.z);
      if (n.dot(up) < 0) n.negate(); // a triangle seen from behind
      const x = Math.max(0, rayLen - toi);
      w.compression = x;
      w.length = toi - cfg.wheelRadius;
      const pv = S.pv.copy(ang).cross(S.tmp.copy(mount).sub(com)).add(lin);
      const vn = pv.dot(up);
      // dampers are stiffer when the spring extends (rebound), like real ones
      let fs = cfg.suspStiffness * x - cfg.suspDamping * vn * (vn > 0 ? 1.7 : 1);
      const stop = cfg.suspTravel * 0.75;
      if (x > stop) fs += 450000 * (x - stop);
      fs = Math.max(0, Math.min(fs, 90000));
      // the road can only push along its surface normal (no free forward push)
      const nUp = Math.max(0.3, n.dot(up));
      this.addImpulse(S.imp.copy(n).multiplyScalar(fs * nUp * dt), mount);

      // ---- tyre forces
      const cp = S.cp.copy(mount).addScaledVector(down, toi);
      const wf = S.wf.copy(fwd);
      if (w.front && this.steer !== 0) wf.applyAxisAngle(up, -this.steer);
      const f = wf.sub(S.tmp.copy(n).multiplyScalar(wf.dot(n))).normalize();
      const lat = S.lat.copy(f).cross(n).normalize();
      const vc = S.vc.copy(ang).cross(S.tmp.copy(cp).sub(com)).add(lin);
      const vLong = vc.dot(f);
      const vLat = vc.dot(lat);
      const rear = !w.front;
      const hb = c.handbrake && rear;
      let mu = w.onRoad ? cfg.grip * surfaceGrip(w.surface, cfg.looseGrip) : cfg.gripOffroad;
      if (hb) mu *= cfg.handbrakeGrip;
      if (Math.abs(vLat) > 2.5) mu *= 0.88; // sliding tyres grip a little less
      const fmax = mu * fs;
      let fLat = -vLat * meff / dt * 0.3;
      let fLong = 0;
      const share = rear ? cfg.rearDrive / 2 : (1 - cfg.rearDrive) / 2;
      fLong += drive * share * (w.onRoad ? 1 : 0.85);
      if (brake > 0) {
        const fb = cfg.brakeForce * (rear ? 0.2 : 0.3) * brake; // slightly front-biased brakes
        fLong -= Math.sign(vLong) * Math.min(fb, (Math.abs(vLong) * meff) / dt * 0.5);
      }
      if (hb) fLong -= Math.sign(vLong) * Math.min(fmax * 0.9, (Math.abs(vLong) * meff) / dt * 0.5);
      // rolling resistance (more on grass)
      fLong -= vLong * (w.onRoad ? SURFACE_ROLL[w.surface] ?? 12 : 90);
      if (c.throttle === 0 && c.brake === 0 && absV < 0.4) fLong -= (vLong * meff) / dt * 0.3; // parking hold
      const tot = Math.hypot(fLat, fLong);
      if (tot > fmax && tot > 0) {
        if (hb) {
          const k = fmax / tot;
          fLat *= k;
          fLong *= k;
        } else {
          // "traction control": cornering grip has priority over driving
          // force, so the car does not spin under power...
          if (Math.abs(fLat) > fmax) fLat = Math.sign(fLat) * fmax;
          const room = Math.sqrt(Math.max(0, fmax * fmax - fLat * fLat));
          // ...but "ABS" shares the grip when braking: up to 65 % of it stays
          // available for the brakes, so you can brake and steer at once
          const lim = brake > 0 ? Math.max(room, fmax * BRAKE_SHARE) : room;
          fLong = Math.max(-lim, Math.min(lim, fLong));
          if (lim > room) {
            const latRoom = Math.sqrt(Math.max(0, fmax * fmax - fLong * fLong));
            fLat = Math.max(-latRoom, Math.min(latRoom, fLat));
          }
        }
        w.slip = Math.min(1, (tot - fmax) / (fmax + 1) + Math.abs(vLat) * 0.1);
      } else w.slip = Math.min(1, Math.abs(vLat) * 0.08);
      if (hb && absV > 3) w.slip = Math.max(w.slip, 0.6);
      skid += w.slip;
      const app = S.app.copy(cp).addScaledVector(up, S.tmp.copy(com).sub(cp).dot(up) * 0.65);
      this.addImpulse(S.imp.copy(f).multiplyScalar(fLong * dt).addScaledVector(lat, fLat * dt), app);
      w.spin += (vLong / cfg.wheelRadius) * dt * (hb ? 0 : 1);
    }
    this.skid = skid / 4;
    this.contacts = contacts;

    // ---- aerodynamics
    const vmag = lin.length();
    if (vmag > 0.1) this.addImpulse(S.imp.copy(lin).multiplyScalar(-cfg.drag * vmag * dt), com);
    // downforce is mostly ground effect: it fades when the wheels leave the road
    if (contacts > 0) this.addImpulse(S.imp.copy(up).multiplyScalar(-cfg.downforce * speed * speed * dt * (contacts / 4)), com);

    // ---- stability control: damp yaw that the steering does not ask for
    if (contacts >= 3 && absV > 4 && !c.handbrake) {
      const wUp = ang.dot(up);
      const wWant = (-speed * Math.tan(this.steer)) / cfg.wheelBase;
      const err = wUp - wWant;
      // only ever slows down a rotation that is too fast (never adds spin)
      if (Math.abs(err) > 0.2 && Math.sign(err) === Math.sign(wUp) && Math.abs(wUp) > Math.abs(wWant)) {
        const tq = -(err - Math.sign(err) * 0.2) * cfg.mass * 2.2;
        body.applyTorqueImpulse({ x: up.x * tq * dt, y: up.y * tq * dt, z: up.z * tq * dt }, true);
      }
    }

    // ---- in the air: gently line the car up with its flight direction
    if (contacts === 0) {
      this.airTime += dt;
      if (this.airTime > 0.15 && vmag > 5 && up.y > 0.35) {
        const vdir = S.tmp.copy(lin).normalize();
        const axis = S.wf.copy(fwd).cross(vdir);
        const pitchAxis = S.lat.copy(right);
        const pitchErr = axis.dot(pitchAxis);
        const rollErr = right.y; // >0 means right side up
        const torque = pitchAxis.multiplyScalar(pitchErr * 2.0 * cfg.mass).addScaledVector(fwd, rollErr * 1.5 * cfg.mass);
        body.applyTorqueImpulse({ x: torque.x * dt, y: torque.y * dt, z: torque.z * dt }, true);
        const w = body.angvel();
        const damp = 1 - 1.5 * dt;
        body.setAngvel({ x: w.x * damp, y: w.y * damp, z: w.z * damp }, true);
      }
    } else this.airTime = 0;

    // ---- engine rpm for the sound / gauges (virtual automatic gearbox)
    const wheelRpm = (absV / cfg.wheelRadius) * 60 / (2 * Math.PI);
    const finalDrive = 3.6;
    let rpm = wheelRpm * cfg.gears[this.gear - 1] * finalDrive;
    if (rpm > cfg.maxRpm * 0.9 && this.gear < cfg.gears.length) this.gear++;
    else if (rpm < cfg.maxRpm * 0.42 && this.gear > 1) this.gear--;
    rpm = wheelRpm * cfg.gears[this.gear - 1] * finalDrive;
    if (contacts === 0 || (absV < 2 && c.throttle > 0)) rpm = Math.max(rpm, 1500 + c.throttle * 4500);
    const tgt = Math.max(900, Math.min(cfg.maxRpm, rpm));
    this.rpm += (tgt - this.rpm) * Math.min(1, dt * 12);
  }

  /** Call after world.step() to detect collisions of the body. */
  afterStep(dt: number) {
    this.syncPose();
    const lv = this.vel;
    const expected = A.exp.copy(this.velBefore).addScaledVector(this.appliedImpulse, 1 / this.cfg.mass).add(_v.set(0, -GRAVITY * dt, 0));
    // Collision impulse in the car's own frame: sideways scrapes along a
    // rail are tolerated much more than head-on hits or belly flops.
    const dv = A.dv.set(lv.x - expected.x, lv.y - expected.y, lv.z - expected.z).applyQuaternion(A.inv.copy(this.rot).invert());
    this.impact = Math.hypot(dv.x * 0.55, dv.y, dv.z);
    this.impactVec.copy(dv);
    // roof contact
    this.roofContact = false;
    const up = A.up.set(0, 1, 0).applyQuaternion(this.rot);
    const pos = this.pos;
    const self = this.collider;
    this.world.contactPairsWith(self, (other) => {
      // another car rubbing against our side is not landing on the roof
      if (other.parent()?.isDynamic()) return;
      this.world.contactPair(self, other, (m) => {
        const n = m.numSolverContacts();
        for (let i = 0; i < n; i++) {
          const p = m.solverContactPoint(i);
          if (!p) continue;
          const rel = _v.set(p.x - pos.x, p.y - pos.y, p.z - pos.z);
          if (rel.dot(up) > this.cfg.size.h * 0.2) this.roofContact = true;
        }
      });
    });
  }

  private addImpulse(imp: Vector3, at: Vector3) {
    this.body.applyImpulseAtPoint({ x: imp.x, y: imp.y, z: imp.z }, { x: at.x, y: at.y, z: at.z }, true);
    this.appliedImpulse.add(imp);
  }

  dispose() {
    this.world.removeRigidBody(this.body);
  }
}
