import { Matrix4, Quaternion, Vector3 } from 'three';
import { GRAVITY } from '../core/constants';
import type { Route } from '../track/route';
import type { Controls, Vehicle } from '../physics/vehicle';
import { makeRng } from '../core/rng';
import { surfaceGrip } from '../core/surfaces';
import { DriverProfile, getDriver } from './drivers';

/**
 * Speed plan along the route: the fastest speed the car can take at every
 * sample (curves, braking distance) plus the minimum speeds for loops and the
 * exact take-off speed for jumps. Derived from the tiles, so it works on any
 * circuit, including ones made in the editor.
 */
export function speedProfile(route: Route, grip: number, factor: number, brakeA = 8.5, gripAt: (i: number) => number = () => 1): { max: Float32Array; min: Float32Array } {
  const S = route.samples;
  const n = S.length;
  const max = new Float32Array(n);
  const min = new Float32Array(n);
  const k = 4;
  for (let i = 0; i < n; i++) {
    const a = S[(i - k + n) % n], b = S[i], c = S[(i + k) % n];
    const t1 = b.p.clone().sub(a.p), t2 = c.p.clone().sub(b.p);
    const ds = (t1.length() + t2.length()) / 2;
    t1.normalize();
    t2.normalize();
    const dT = t2.sub(t1).divideScalar(Math.max(0.1, ds));
    const right = b.right;
    // Cornering limit, also on banked road: the sideways force needed
    // (v^2 * sideways curvature + the slope's pull) must stay within the
    // tyre grip times the normal force (gravity + the curve pressing the car
    // into a banked road). On flat road this is v = sqrt(mu * g / curvature).
    const mu = grip * gripAt(i);
    let cl = dT.dot(right);
    let gl = -GRAVITY * right.y;
    if (cl < 0) {
      cl = -cl;
      gl = -gl;
    }
    const kn = dT.dot(b.up);
    const den = cl - mu * kn;
    const num = mu * GRAVITY * Math.max(0.2, b.up.y) - gl;
    let v = cl > 1e-4 && den > 1e-5 ? Math.sqrt(Math.max(1, num / den)) : 80;
    // over a crest the car would take off: stay below the lift-off speed
    const kv = -dT.dot(b.up);
    if (kv > 1e-3 && !a.jump && !b.jump && !c.jump) v = Math.min(v, Math.sqrt((0.9 * GRAVITY * Math.max(0.3, b.up.y)) / kv));
    v = Math.min(v * factor, 75, b.maxSpeed);
    max[i] = v;
    min[i] = b.minSpeed;
  }
  // a loop/jump needs its speed already on the approach
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = (i + 1) % n;
      const d = S[i].p.distanceTo(S[j].p);
      max[i] = Math.min(max[i], Math.sqrt(max[j] * max[j] + 2 * brakeA * Math.min(gripAt(i), gripAt(j)) * d));
    }
  }
  for (let i = 0; i < n; i++) max[i] = Math.max(max[i], min[i]);
  return { max, min };
}

/** Finds the nearest route sample around a previous index. */
export function trackSample(route: Route, pos: Vector3, last: number, back = 12, ahead = 50): number {
  const S = route.samples;
  const n = S.length;
  let best = last, bd = Infinity;
  for (let o = -back; o <= ahead; o++) {
    const i = (last + o + n) % n;
    const d = S[i].p.distanceToSquared(pos);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/**
 * Sideways offset of the driving line (m, + = right) for drivers that cut
 * corners: towards the inside of each bend, smoothed, and zero on stunts.
 */
export function cornerLine(route: Route, cut: number): Float32Array {
  const S = route.samples;
  const n = S.length;
  const raw = new Float32Array(n);
  const off = new Float32Array(n);
  if (cut <= 0) return off;
  const k = 4;
  const masked = (i: number) => {
    const s = S[i];
    return s.rigid || s.assist || s.jump || s.air || s.tight || s.minSpeed > 0;
  };
  for (let i = 0; i < n; i++) {
    const a = S[(i - k + n) % n], b = S[i], c = S[(i + k) % n];
    const t1 = b.p.clone().sub(a.p), t2 = c.p.clone().sub(b.p);
    const ds = (t1.length() + t2.length()) / 2;
    const dT = t2.normalize().sub(t1.normalize()).divideScalar(Math.max(0.1, ds));
    const right = b.right;
    const sk = dT.dot(right);
    raw[i] = Math.sign(sk) * cut * 3.2 * Math.min(1, Math.abs(sk) * 16);
  }
  // smooth, then fade out near stunts
  const W = 12;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let o = -W; o <= W; o++) sum += raw[(i + o + n) % n];
    off[i] = sum / (2 * W + 1);
  }
  const dist = new Float32Array(n).fill(1e9);
  for (let pass = 0; pass < 2; pass++)
    for (let q = 0; q < n * 2; q++) {
      const i = pass === 0 ? q % n : (n * 2 - 1 - q) % n;
      const prev = pass === 0 ? (i - 1 + n) % n : (i + 1) % n;
      dist[i] = masked(i) ? 0 : Math.min(dist[i], dist[prev] + 1);
    }
  for (let i = 0; i < n; i++) off[i] *= Math.min(1, dist[i] / 15);
  return off;
}

/** Scratch objects (the AI runs every physics step: no allocations). */
const D = { inv: new Quaternion(), rel: new Vector3(), tmp: new Vector3(), local: new Vector3(), fwd: new Vector3() };
const L = { a: new Vector3(), b: new Vector3(), fwd: new Vector3() };

export class AIDriver {
  idx = 0;
  profile: DriverProfile;
  private plan: { max: Float32Array; min: Float32Array };
  private line: Float32Array;
  private rng: () => number;
  private noise = 0;
  private avoid = 0;
  private stuckTime = 0;
  private lostTime = 0;
  wantsReset = false;

  constructor(private route: Route, driver: DriverProfile | string | number, grip: number, seed = 1, looseGrip = 1) {
    this.profile = typeof driver === 'object' ? driver : getDriver(driver);
    const p = this.profile;
    // dirt and ice: slower in corners and longer braking distances
    this.plan = speedProfile(route, grip * p.gripUse, p.speed, p.brakeA, (i) => surfaceGrip(route.samples[i].surface, looseGrip));
    this.line = cornerLine(route, p.cut);
    this.rng = makeRng(seed);
  }

  resetTo(idx: number) {
    this.idx = idx;
    this.stuckTime = 0;
    this.lostTime = 0;
    this.wantsReset = false;
  }

  /**
   * @param others positions and velocities of the other cars: the AI passes
   *               a slower car instead of running into it
   */
  drive(car: Vehicle, dt: number, others: { pos: Vector3; vel: Vector3 }[] = []): Controls {
    const S = this.route.samples;
    const n = S.length;
    const pos = car.position;
    const q = car.quaternion;
    this.idx = trackSample(this.route, pos, this.idx);
    const v = car.speed;
    const absV = Math.abs(v);

    // ---- steering: pure pursuit on a point ahead on the line
    const rigid = S[this.idx].rigid;
    const tight = S[this.idx].tight || S[(this.idx + 6) % n].tight;
    const look = rigid ? 7 : Math.max(9, Math.min(26, 5 + absV * 0.55));
    let j = this.idx, d = 0;
    while (d < look) {
      const nj = (j + 1) % n;
      d += S[j].p.distanceTo(S[nj].p);
      j = nj;
    }
    const inv = D.inv.copy(q).invert();
    // ---- traffic: a car close ahead on our line? move over to pass it
    let follow = Infinity;
    let dodge = 0;
    if (others.length && !rigid) {
      const myVel = car.velocity;
      for (const o of others) {
        const rel = D.rel.copy(o.pos).sub(pos).applyQuaternion(inv); // x right, z backwards
        const ahead = -rel.z;
        if (ahead < 1 || ahead > 28 || Math.abs(rel.y) > 3) continue;
        const closing = D.tmp.copy(myVel).sub(o.vel).dot(S[this.idx].t);
        if (Math.abs(rel.x) < 2.4 && (closing > 0.5 || ahead < 7)) {
          // pass on the side with more room (away from where the other car is)
          dodge = rel.x > 0 ? -1 : 1;
          if (ahead < 9) follow = Math.min(follow, o.vel.length());
        }
      }
    }
    const dodgeWant = dodge * 3.1;
    this.avoid += (dodgeWant - this.avoid) * Math.min(1, dt * (dodge ? 2.5 : 0.8));
    const lineHere = Math.max(-3.4, Math.min(3.4, this.line[j] + this.avoid));
    const local = D.local.copy(S[j].p).addScaledVector(S[j].right, lineHere).sub(pos).applyQuaternion(inv);
    const dist2 = Math.max(1, local.x * local.x + local.z * local.z);
    const angle = Math.atan((2 * car.cfg.wheelBase * local.x) / dist2);
    const steerMax = car.cfg.steerMax / (1 + absV / 16);
    // plus a correction for the sideways distance to the line
    const here = S[this.idx];
    const rightV = here.right;
    const lat = D.tmp.copy(pos).sub(here.p).dot(rightV) - Math.max(-3.4, Math.min(3.4, this.line[this.idx] + this.avoid));
    let steer: number;
    if (!rigid && !tight) {
      const corr = -Math.atan((0.6 * lat) / (absV + 4));
      steer = Math.max(-1, Math.min(1, (angle + corr) / steerMax));
    } else {
      // loops / corkscrews / chicanes: feed-forward from the road's sideways
      // curvature (Stanley controller on heading and lateral error)
      steer = laneAssist(this.route, this.idx, car);
    }
    // small human-like mistakes: a wandering hand on the wheel
    const wob = this.profile.wobble;
    if (wob > 0) {
      this.noise += (-this.noise * 1.5 + (this.rng() * 2 - 1) * 9) * dt;
      if (!rigid) steer = Math.max(-1, Math.min(1, steer + this.noise * wob * 0.09));
    }
    const grounded = car.wheelsOnGround > 0;
    if (!grounded) steer = 0;

    // ---- speed: look a little ahead so braking starts in time
    const aheadIdx = (this.idx + Math.round(Math.max(2, absV * 0.25) / 1.5)) % n;
    let want = Math.min(this.plan.max[aheadIdx], this.plan.max[this.idx]);
    const need = Math.max(this.plan.min[aheadIdx], this.plan.min[this.idx]);
    want = Math.max(want, need);
    // stuck behind a car with no room to pass: don't ram it
    if (follow < Infinity && !S[this.idx].jump && need === 0) want = Math.min(want, follow);
    // off the line? slow down to get back
    const off = S[this.idx].p.distanceTo(pos);
    if (off > 7 && !S[this.idx].air) want = Math.min(want, 14);
    const err = want - v;
    let throttle = 0, brake = 0;
    if (err > 0) throttle = Math.min(1, 0.25 + err * 0.35);
    else if (err < -0.8) brake = Math.min(1, -err * 0.25);
    else throttle = 0.15;
    if (!grounded) {
      throttle = 0;
      brake = 0;
    }

    // ---- stuck detection: ask for a reset (like pressing R)
    if (absV < 1.0) this.stuckTime += dt;
    else this.stuckTime = 0;
    if (this.stuckTime > 3) this.wantsReset = true;
    // lost: far from the line, or driving the wrong way
    const fwd = D.fwd.set(0, 0, -1).applyQuaternion(q);
    const flatOff = Math.hypot(pos.x - here.p.x, pos.z - here.p.z);
    if ((flatOff > 12 && !here.air) || (fwd.dot(here.t) < -0.2 && absV > 2)) this.lostTime += dt;
    else this.lostTime = 0;
    if (this.lostTime > 1.5) this.wantsReset = true;

    return { throttle, brake, steer, handbrake: false };
  }
}

/**
 * Steering (-1..1) that keeps the car on the lane of a loop or corkscrew.
 * Used by the AI and, blended with the player's input, as a driving aid.
 */
export function laneAssist(route: Route, idx: number, car: Vehicle): number {
  const S = route.samples;
  const n = S.length;
  const here = S[idx];
  const pos = car.position;
  const q = car.quaternion;
  const absV = Math.abs(car.speed);
  const rightV = here.right;
  const lat = L.a.copy(pos).sub(here.p).dot(rightV);
  const a2 = S[(idx + 3) % n], b2 = S[(idx + 5) % n];
  const ds = Math.max(0.5, a2.p.distanceTo(b2.p));
  const kap = L.b.copy(b2.t).sub(a2.t).divideScalar(ds).dot(rightV);
  const fwdV = L.fwd.set(0, 0, -1).applyQuaternion(q);
  const he = Math.atan2(L.a.copy(fwdV).cross(here.t).dot(here.up), fwdV.dot(here.t));
  const delta = Math.atan(car.cfg.wheelBase * kap) - he * 1.0 - Math.atan((3 * lat) / (absV + 2));
  const steerMax = car.cfg.steerMax / (1 + absV / 16);
  return Math.max(-1, Math.min(1, delta / steerMax));
}

export function orientationFrom(t: Vector3, up: Vector3): Quaternion {
  const f = t.clone().normalize();
  const r = f.clone().cross(up).normalize();
  const u = r.clone().cross(f).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(r, u, f.negate()));
}
