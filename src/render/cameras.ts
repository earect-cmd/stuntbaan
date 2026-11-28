import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { Route } from '../track/route';

export const CAMERA_NAMES = ['Chase', 'Bumper', 'Trackside'];

/**
 * Three cameras: chase (behind the car, follows it through loops), bumper
 * (on the car's nose) and trackside (fixed TV-style spots along the track).
 */
export class CameraRig {
  mode: 0 | 1 | 2 = 0;
  private upS = new Vector3(0, 1, 0);
  private fwdS = new Vector3(0, 0, -1);
  private pos = new Vector3();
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

  reset() {
    this.initialized = false;
    this.spot = -1;
  }

  next() {
    this.mode = ((this.mode + 1) % 3) as 0 | 1 | 2;
    this.initialized = false;
  }

  update(dt: number, p: Vector3, q: Quaternion, vel: Vector3, progressS: number, frozen = false) {
    const cam = this.cam;
    const up = new Vector3(0, 1, 0).applyQuaternion(q);
    const fwd = new Vector3(0, 0, -1).applyQuaternion(q);
    if (this.mode === 1) {
      cam.position.copy(p).addScaledVector(up, 0.75).addScaledVector(fwd, -0.2);
      cam.up.copy(up);
      cam.lookAt(cam.position.clone().addScaledVector(fwd, 10).addScaledVector(up, -0.3));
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
      void progressS;
      if (this.spot < 0 || this.spots[this.spot].p.distanceTo(p) > 85) this.spot = best;
      cam.position.copy(this.spots[this.spot].p);
      cam.up.set(0, 1, 0);
      cam.lookAt(p);
      return;
    }
    // chase camera
    if (!this.initialized) {
      this.upS.copy(up);
      this.fwdS.copy(fwd);
      this.pos.copy(p).addScaledVector(fwd, -8).addScaledVector(up, 3);
      this.initialized = true;
    }
    if (!frozen) {
      // blend the car's facing with its direction of travel (stable in flight)
      const travel = vel.lengthSq() > 25 ? vel.clone().normalize() : fwd;
      const want = fwd.clone().lerp(travel, 0.35).normalize();
      const ku = 1 - Math.exp(-dt * 3.2);
      const kf = 1 - Math.exp(-dt * 5);
      this.upS.lerp(up.y > -0.2 || this.upS.dot(up) > 0 ? up : this.upS, ku).normalize();
      this.fwdS.lerp(want, kf).normalize();
    }
    const desired = p.clone().addScaledVector(this.fwdS, -7.8).addScaledVector(this.upS, 2.7);
    const kp = frozen ? 1 - Math.exp(-dt * 1.5) : 1 - Math.exp(-dt * 12);
    this.pos.lerp(desired, kp);
    cam.position.copy(this.pos);
    cam.up.copy(this.upS);
    cam.lookAt(p.clone().addScaledVector(this.upS, 1.1).addScaledVector(this.fwdS, 2));
  }
}
