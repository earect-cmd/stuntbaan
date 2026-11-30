import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { Route } from '../track/route';

export const CAMERA_NAMES = ['Chase', 'Bumper', 'Trackside'];

/**
 * Three cameras: chase (behind the car, follows it through loops), bumper
 * (on the car's nose) and trackside (fixed TV-style spots along the track).
 */
/** Scratch vectors, reused every frame. */
const C = { up: new Vector3(), fwd: new Vector3(), a: new Vector3(), b: new Vector3(), c: new Vector3() };

export class CameraRig {
  mode: 0 | 1 | 2 = 0;
  private upS = new Vector3(0, 1, 0);
  private fwdS = new Vector3(0, 0, -1);
  private pos = new Vector3();
  private look = new Vector3();
  private bUp = new Vector3(0, 1, 0);
  private bFwd = new Vector3(0, 0, -1);
  private initialized = false;
  private spots: { p: Vector3; s: number }[] = [];
  private spot = -1;

  constructor(private cam: PerspectiveCamera, route: Route | null) {
    if (route) {
      // trackside spots every ~70 m, alternating sides
      const S = route.samples;
      let next = 20, side = 1;
      for (const s of S) {
        if (s.s < next) continue;
        if (s.rigid || s.air) continue;
        const right = s.t.clone().cross(s.up).normalize();
        const p = s.p.clone().addScaledVector(right, side * 16).add(new Vector3(0, 6 + Math.abs(s.p.y) * 0.2, 0));
        this.spots.push({ p, s: s.s });
        side = -side;
        next = s.s + 70;
      }
    }
  }

  next() {
    this.mode = ((this.mode + 1) % 3) as 0 | 1 | 2;
    this.initialized = false;
  }

  /**
   * @param roadUp  surface normal of the road under the car (null when off the
   *                road): the chase camera follows the road instead of the
   *                body, so suspension bounce and body roll don't shake the view
   * @param rigid   true inside loops / corkscrews
   */
  update(dt: number, p: Vector3, q: Quaternion, vel: Vector3, frozen = false, roadUp: Vector3 | null = null, rigid = false) {
    const cam = this.cam;
    const up = C.up.set(0, 1, 0).applyQuaternion(q);
    const fwd = C.fwd.set(0, 0, -1).applyQuaternion(q);
    if (this.mode === 1) {
      // bumper: attached to the car, but its view direction filters out the
      // high-frequency shake of the suspension
      if (!this.initialized) {
        this.bUp.copy(up);
        this.bFwd.copy(fwd);
        this.initialized = true;
      }
      const kb = 1 - Math.exp(-dt * 14);
      this.bUp.lerp(up, kb).normalize();
      this.bFwd.lerp(fwd, kb).normalize();
      cam.position.copy(p).addScaledVector(up, 0.75).addScaledVector(fwd, -0.2);
      cam.up.copy(this.bUp);
      cam.lookAt(C.a.copy(cam.position).addScaledVector(this.bFwd, 10).addScaledVector(this.bUp, -0.3));
      return;
    }
    if (this.mode === 2 && this.spots.length) {
      // choose the spot best placed ahead of the car
      let best = 0, bd = Infinity;
      this.spots.forEach((sp, i) => {
        const d = sp.p.distanceTo(p);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      if (this.spot < 0 || this.spots[this.spot].p.distanceTo(p) > 85) this.spot = best;
      cam.position.copy(this.spots[this.spot].p);
      cam.up.set(0, 1, 0);
      if (!this.initialized) {
        this.look.copy(p);
        this.initialized = true;
      }
      this.look.lerp(p, 1 - Math.exp(-dt * 10));
      cam.lookAt(this.look);
      return;
    }
    // chase camera
    if (!this.initialized) {
      this.upS.copy(roadUp ?? up);
      this.fwdS.copy(fwd);
      this.pos.copy(p).addScaledVector(fwd, -8).addScaledVector(up, 3);
      this.look.copy(p);
      this.initialized = true;
    }
    if (!frozen) {
      // blend the car's facing with its direction of travel (stable in flight)
      const travel = vel.lengthSq() > 25 ? C.a.copy(vel).normalize() : fwd;
      const want = C.b.copy(fwd).lerp(travel, 0.35).normalize();
      // which way is "up" for the camera: the road's normal, or (off the road
      // / in the air) the world's up unless the car is upside down in a stunt
      const upWant = roadUp ?? (up.y > -0.2 || this.upS.dot(up) > 0 ? C.c.set(0, 1, 0).lerp(up, 0.3).normalize() : this.upS);
      const ku = 1 - Math.exp(-dt * (rigid ? 4 : 2.5));
      const kf = 1 - Math.exp(-dt * 5);
      this.upS.lerp(upWant, ku).normalize();
      this.fwdS.lerp(want, kf).normalize();
      // keep forward perpendicular to up
      this.fwdS.addScaledVector(this.upS, -this.fwdS.dot(this.upS)).normalize();
    }
    const desired = C.a.copy(p).addScaledVector(this.fwdS, -7.8).addScaledVector(this.upS, 2.7);
    const kp = frozen ? 1 - Math.exp(-dt * 1.5) : 1 - Math.exp(-dt * 12);
    // Follow the car tightly sideways and along the road, but soften the
    // up/down motion (bumps, landings) outside loops.
    const kv = frozen || rigid ? kp : 1 - Math.exp(-dt * 5);
    const d = desired.sub(this.pos);
    const dUp = d.dot(this.upS);
    d.addScaledVector(this.upS, -dUp);
    this.pos.addScaledVector(d, kp).addScaledVector(this.upS, dUp * kv);
    cam.position.copy(this.pos);
    cam.up.copy(this.upS);
    const target = C.b.copy(p).addScaledVector(this.upS, 1.1).addScaledVector(this.fwdS, 2);
    const lt = target.sub(this.look);
    const ltUp = lt.dot(this.upS);
    lt.addScaledVector(this.upS, -ltUp);
    this.look.add(lt).addScaledVector(this.upS, ltUp * (rigid ? 1 : 1 - Math.exp(-dt * 9)));
    cam.lookAt(this.look);
  }
}
