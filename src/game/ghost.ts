import { Quaternion, Vector3 } from 'three';

/** Ghost samples: position + rotation, 20 per second. */
export const GHOST_HZ = 20;

export interface GhostData {
  trackId: string;
  time: number;
  /** car driven in this run (older ghosts: the default car) */
  car?: string;
  /** Flattened [x, y, z, qx, qy, qz, qw] per sample. */
  frames: Float32Array;
}

export class GhostRecorder {
  private buf: number[] = [];
  private next = 0;

  record(t: number, p: Vector3, q: Quaternion) {
    while (t >= this.next) {
      this.buf.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w);
      this.next += 1 / GHOST_HZ;
    }
  }

  finish(trackId: string, time: number, car?: string): GhostData {
    return { trackId, time, car, frames: new Float32Array(this.buf) };
  }
}

export class GhostPlayer {
  private count: number;
  constructor(public data: GhostData) {
    this.count = data.frames.length / 7;
  }

  /** Pose at race time t (seconds). Returns null after the end. */
  sample(t: number, outP: Vector3, outQ: Quaternion): boolean {
    if (this.count < 2) return false;
    const f = t * GHOST_HZ;
    const i = Math.floor(f);
    if (i >= this.count - 1) {
      this.read(this.count - 1, outP, outQ);
      return false;
    }
    const k = Math.max(0, f - i);
    const a = Math.max(0, i);
    const F = this.data.frames;
    const o1 = a * 7, o2 = (a + 1) * 7;
    outP.set(F[o1] + (F[o2] - F[o1]) * k, F[o1 + 1] + (F[o2 + 1] - F[o1 + 1]) * k, F[o1 + 2] + (F[o2 + 2] - F[o1 + 2]) * k);
    const q1 = new Quaternion(F[o1 + 3], F[o1 + 4], F[o1 + 5], F[o1 + 6]);
    const q2 = new Quaternion(F[o2 + 3], F[o2 + 4], F[o2 + 5], F[o2 + 6]);
    outQ.copy(q1).slerp(q2, k);
    return true;
  }

  private read(i: number, p: Vector3, q: Quaternion) {
    const F = this.data.frames;
    const o = i * 7;
    p.set(F[o], F[o + 1], F[o + 2]);
    q.set(F[o + 3], F[o + 4], F[o + 5], F[o + 6]);
  }
}
