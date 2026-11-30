import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import type { CarConfig } from '../game/cars';
import { MeshData } from '../track/mesh';

/**
 * Procedural low-poly car built from a few boxes and a wedge-shaped cabin.
 * Proportions come from the car config, so new cars get a body for free.
 */
export class CarModel {
  group = new Group();
  body: Mesh;
  wheels: Group[] = [];
  private mats: MeshLambertMaterial[] = [];

  constructor(cfg: CarConfig, opts: { ghost?: boolean; shadows?: boolean } = {}) {
    const md = new MeshData();
    const { w, h, l } = cfg.size;
    const paint = new Color(cfg.color);
    const accent = new Color(cfg.accent);
    const dark = new Color('#2f3245');
    const glass = new Color('#3d4a66');
    const light = new Color('#fff6c7');
    const tail = new Color('#ff6b6b');
    const yb = -h / 2 + 0.18; // bottom of the body relative to physics centre
    const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: Color) =>
      md.addBox(new Matrix4().makeTranslation(x, y, z), sx, sy, sz, c, false);
    const lights = (yl: number, yt: number) => {
      box(-w * 0.32, yl, -l / 2 + 0.12, 0.42, 0.14, 0.06, light);
      box(w * 0.32, yl, -l / 2 + 0.12, 0.42, 0.14, 0.06, light);
      box(-w * 0.32, yt, l / 2 + 0.01, 0.46, 0.12, 0.04, tail);
      box(w * 0.32, yt, l / 2 + 0.01, 0.46, 0.12, 0.04, tail);
    };
    switch (cfg.style) {
      case 'super': // long, low and wide, cabin forward, big rear wing
        box(0, yb + 0.2, 0.2, w, 0.4, l - 0.4, paint);
        wedge(md, w * 0.98, 0.3, 0.95, yb + 0.03, -l / 2 + 0.05, paint);
        cabin(md, w * 0.8, w * 0.58, 0.36, 1.75, 1.0, yb + 0.4, 0.0, paint, glass);
        box(-w / 2 - 0.01, yb + 0.28, 0.75, 0.04, 0.18, 0.9, dark); // side intakes
        box(w / 2 + 0.01, yb + 0.28, 0.75, 0.04, 0.18, 0.9, dark);
        box(-0.28, yb + 0.405, 1.1, 0.16, 0.02, 1.3, accent); // twin stripes
        box(0.28, yb + 0.405, 1.1, 0.16, 0.02, 1.3, accent);
        box(0, yb + 0.9, l / 2 - 0.28, w * 0.96, 0.07, 0.5, accent); // wing
        box(-w * 0.3, yb + 0.66, l / 2 - 0.28, 0.08, 0.44, 0.14, dark);
        box(w * 0.3, yb + 0.66, l / 2 - 0.28, 0.08, 0.44, 0.14, dark);
        box(0, yb + 0.1, l / 2 - 0.05, w * 0.8, 0.12, 0.12, dark); // diffuser
        lights(yb + 0.27, yb + 0.3);
        break;
      case 'wedge': // sharp wedge nose, bubble cabin, louvred rear deck
        box(0, yb + 0.22, 0.4, w, 0.44, l - 0.8, paint);
        wedge(md, w * 0.96, 0.24, 1.3, yb + 0.03, -l / 2 + 0.05, paint);
        cabin(md, w * 0.78, w * 0.52, 0.4, 1.55, 0.85, yb + 0.44, 0.3, paint, glass);
        for (let k = 0; k < 4; k++) box(0, yb + 0.445, 1.15 + k * 0.22, w * 0.7, 0.02, 0.1, dark);
        box(-w / 2 - 0.01, yb + 0.25, 0.2, 0.03, 0.08, l * 0.75, accent); // side stripes
        box(w / 2 + 0.01, yb + 0.25, 0.2, 0.03, 0.08, l * 0.75, accent);
        box(0, yb + 0.5, l / 2 - 0.08, w * 0.92, 0.06, 0.18, accent); // lip spoiler
        lights(yb + 0.2, yb + 0.33);
        break;
      case 'pickup': { // tall body, cab up front, open bed, light bar
        const top = yb + 0.66;
        box(0, yb + 0.33, 0, w, 0.62, l - 0.1, paint);
        box(0, top + 0.005, -l / 2 + 0.6, w * 0.98, 0.02, 1.0, paint); // hood
        cabin(md, w * 0.94, w * 0.88, 0.62, 1.55, 1.35, top, -0.55, paint, glass);
        const bz = l / 2 - 0.85, bl = 1.6; // bed
        box(0, top - 0.25, bz, w * 0.88, 0.04, bl, dark);
        box(-w / 2 + 0.06, top + 0.14, bz, 0.12, 0.28, bl, paint);
        box(w / 2 - 0.06, top + 0.14, bz, 0.12, 0.28, bl, paint);
        box(0, top + 0.14, l / 2 - 0.08, w, 0.28, 0.12, paint); // tailgate
        box(0, top + 0.3, bz - bl / 2 + 0.06, w * 0.9, 0.08, 0.08, dark); // roll bar
        box(-w * 0.43, top + 0.14, bz - bl / 2 + 0.06, 0.08, 0.36, 0.08, dark);
        box(w * 0.43, top + 0.14, bz - bl / 2 + 0.06, 0.08, 0.36, 0.08, dark);
        box(0, top + 0.68, -0.55, w * 0.6, 0.1, 0.12, dark); // light bar
        for (const x of [-0.35, -0.12, 0.12, 0.35]) box(x * w, top + 0.68, -0.62, 0.16, 0.08, 0.03, light);
        box(0, yb + 0.2, -l / 2 - 0.02, w * 0.8, 0.12, 0.1, dark); // bull bar
        box(0, yb + 0.46, -l / 2 - 0.02, w * 0.5, 0.06, 0.08, dark);
        box(0, yb + 0.15, 0, w * 0.75, 0.1, l * 0.8, accent); // side steps
        lights(yb + 0.48, yb + 0.5);
        break;
      }
      case 'hatch': // short and tall, cabin running to a squared-off tail
        box(0, yb + 0.28, 0.05, w, 0.56, l - 0.1, paint);
        wedge(md, w * 0.96, 0.4, 0.55, yb + 0.04, -l / 2, paint);
        cabin(md, w * 0.9, w * 0.82, 0.55, 2.35, 1.95, yb + 0.56, 0.55, paint, glass);
        box(0, yb + 1.14, l / 2 - 0.25, w * 0.8, 0.06, 0.25, accent); // roof spoiler
        box(0, yb + 0.57, -0.95, w * 0.5, 0.02, 0.6, accent); // bonnet stripe
        lights(yb + 0.34, yb + 0.45);
        break;
      case 'italian': { // flat wedge, cabin far forward, louvres and a small wing
        box(0, yb + 0.19, 0.25, w, 0.38, l - 0.5, paint);
        wedge(md, w * 0.98, 0.18, 1.5, yb + 0.03, -l / 2 + 0.02, paint);
        cabin(md, w * 0.8, w * 0.56, 0.34, 1.55, 0.8, yb + 0.38, -0.2, paint, glass);
        for (let k = 0; k < 5; k++) box(0, yb + 0.385, 0.85 + k * 0.2, w * 0.62, 0.02, 0.09, dark);
        box(-w / 2 - 0.01, yb + 0.3, 0.35, 0.03, 0.16, 0.7, dark); // side intakes
        box(w / 2 + 0.01, yb + 0.3, 0.35, 0.03, 0.16, 0.7, dark);
        box(0, yb + 0.72, l / 2 - 0.22, w * 0.86, 0.06, 0.36, paint); // wing
        box(-w * 0.28, yb + 0.55, l / 2 - 0.22, 0.07, 0.32, 0.12, dark);
        box(w * 0.28, yb + 0.55, l / 2 - 0.22, 0.07, 0.32, 0.12, dark);
        lights(yb + 0.18, yb + 0.28);
        break;
      }
      case 'proto': { // long, low, wheel arches, bubble canopy, tail fin
        box(0, yb + 0.16, 0.1, w * 0.9, 0.3, l - 0.3, paint);
        wedge(md, w * 0.9, 0.16, 1.0, yb + 0.02, -l / 2, paint);
        for (const sx of [-1, 1])
          for (const sz of [-1, 1]) box(sx * w * 0.38, yb + 0.33, (sz * cfg.wheelBase) / 2, w * 0.26, 0.3, 1.0, paint); // arches
        cabin(md, w * 0.5, w * 0.38, 0.32, 1.3, 0.75, yb + 0.31, -0.25, paint, glass);
        box(0, yb + 0.62, 1.15, 0.06, 0.5, 1.2, accent); // fin
        box(0, yb + 0.82, l / 2 - 0.2, w * 0.95, 0.06, 0.4, accent); // wing
        box(-w * 0.35, yb + 0.6, l / 2 - 0.2, 0.06, 0.4, 0.3, dark);
        box(w * 0.35, yb + 0.6, l / 2 - 0.2, 0.06, 0.4, 0.3, dark);
        box(0, yb + 0.06, -l / 2 + 0.05, w * 0.95, 0.04, 0.3, dark); // splitter
        box(0, yb + 0.315, -0.9, w * 0.25, 0.02, 1.6, accent); // stripe
        lights(yb + 0.2, yb + 0.3);
        break;
      }
      case 'openwheel': { // narrow tub, open cockpit, front and rear wings, sidepods
        box(0, yb + 0.2, 0.25, w * 0.62, 0.32, l * 0.62, paint);
        wedge(md, w * 0.45, 0.16, 1.5, yb + 0.1, -l / 2 + 0.15, paint);
        box(0, yb + 0.12, -l / 2 + 0.2, cfg.track + 0.35, 0.05, 0.45, accent); // front wing
        box(0, yb + 0.85, l / 2 - 0.2, cfg.track * 0.7, 0.06, 0.4, accent); // rear wing
        box(-cfg.track * 0.33, yb + 0.6, l / 2 - 0.2, 0.05, 0.5, 0.4, paint);
        box(cfg.track * 0.33, yb + 0.6, l / 2 - 0.2, 0.05, 0.5, 0.4, paint);
        for (const sx of [-1, 1]) box(sx * w * 0.62, yb + 0.2, 0.35, w * 0.5, 0.26, 1.5, paint); // sidepods
        box(0, yb + 0.38, -0.1, w * 0.4, 0.06, 0.7, dark); // cockpit opening
        box(0, yb + 0.5, -0.05, 0.28, 0.26, 0.3, new Color('#ffd166')); // helmet
        box(0, yb + 0.45, 0.9, 0.24, 0.32, 1.0, paint); // engine cover / airbox
        box(0, yb + 0.6, 0.55, 0.2, 0.12, 0.18, dark);
        box(0, yb + 0.3, l / 2 + 0.01, 0.2, 0.1, 0.04, tail);
        break;
      }
      case 'rally': { // upright coupe, light pod, roof scoop, mud flaps, stripes
        box(0, yb + 0.28, 0.05, w, 0.56, l - 0.1, paint);
        wedge(md, w * 0.96, 0.38, 0.5, yb + 0.04, -l / 2, paint);
        cabin(md, w * 0.9, w * 0.78, 0.55, 2.0, 1.55, yb + 0.56, 0.35, paint, glass);
        box(0, yb + 1.13, 0.2, 0.4, 0.08, 0.5, dark); // roof scoop
        box(0, yb + 0.6, -l / 2 + 0.35, w * 0.7, 0.14, 0.12, dark); // light pod
        for (const x of [-0.27, -0.09, 0.09, 0.27]) box(x * w, yb + 0.6, -l / 2 + 0.28, 0.18, 0.12, 0.03, light);
        for (const sx of [-1, 1]) box(sx * w * 0.42, yb + 0.12, l / 2 - 0.55, 0.3, 0.3, 0.03, dark); // mud flaps
        box(-w / 2 - 0.01, yb + 0.32, 0, 0.03, 0.12, l * 0.9, accent);
        box(w / 2 + 0.01, yb + 0.32, 0, 0.03, 0.12, l * 0.9, accent);
        box(0, yb + 0.57, -1.0, w * 0.3, 0.02, 1.1, accent);
        box(0, yb + 0.68, l / 2 - 0.15, w * 0.8, 0.06, 0.25, accent);
        lights(yb + 0.36, yb + 0.44);
        break;
      }
      case 'muscle': { // long bonnet with a scoop, fastback, twin stripes, ducktail
        box(0, yb + 0.27, 0.05, w, 0.54, l - 0.1, paint);
        wedge(md, w * 0.97, 0.42, 0.35, yb + 0.04, -l / 2, paint);
        cabin(md, w * 0.84, w * 0.66, 0.44, 2.0, 1.0, yb + 0.54, 0.6, paint, glass);
        box(0, yb + 0.6, -0.95, 0.55, 0.12, 0.8, dark); // bonnet scoop
        box(-0.2, yb + 0.545, 0.05, 0.22, 0.02, l - 0.2, accent); // stripes
        box(0.2, yb + 0.545, 0.05, 0.22, 0.02, l - 0.2, accent);
        box(0, yb + 0.6, l / 2 - 0.12, w * 0.95, 0.08, 0.2, paint); // ducktail
        box(-w * 0.36, yb + 0.12, l / 2 + 0.02, 0.16, 0.08, 0.06, dark); // exhausts
        box(w * 0.36, yb + 0.12, l / 2 + 0.02, 0.16, 0.08, 0.06, dark);
        lights(yb + 0.36, yb + 0.42);
        break;
      }
      default: // 'gt'
        box(0, yb + 0.25, 0.15, w, 0.5, l - 0.3, paint);
        wedge(md, w * 0.96, 0.42, 0.62, yb + 0.04, -l / 2 + 0.15, paint);
        cabin(md, w * 0.86, w * 0.7, 0.5, 1.9, 1.35, yb + 0.5, 0.25, paint, glass);
        box(0, yb + 0.505, -0.3, 0.42, 0.02, l * 0.62, accent);
        box(0, yb + 0.78, l / 2 - 0.2, w * 0.9, 0.08, 0.38, accent);
        box(-w * 0.35, yb + 0.62, l / 2 - 0.2, 0.08, 0.26, 0.2, dark);
        box(w * 0.35, yb + 0.62, l / 2 - 0.2, 0.08, 0.26, 0.2, dark);
        lights(yb + 0.33, yb + 0.38);
    }
    // underbody
    box(0, yb + 0.02, 0.1, w * 0.9, 0.06, l * 0.86, dark);

    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(md.positions), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(md.colors), 3));
    g.setIndex(md.indices);
    g.computeVertexNormals();
    const bodyMat = new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide });
    this.mats.push(bodyMat);
    this.body = new Mesh(g, bodyMat);
    this.group.add(this.body);

    const wheelGeo = new CylinderGeometry(cfg.wheelRadius, cfg.wheelRadius, 0.3, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new CylinderGeometry(cfg.wheelRadius * 0.55, cfg.wheelRadius * 0.55, 0.32, 6);
    hubGeo.rotateZ(Math.PI / 2);
    const tyreMat = new MeshLambertMaterial({ color: dark, flatShading: true });
    const hubMat = new MeshLambertMaterial({ color: accent, flatShading: true });
    this.mats.push(tyreMat, hubMat);
    for (let i = 0; i < 4; i++) {
      const wg = new Group();
      const spin = new Group();
      spin.add(new Mesh(wheelGeo, tyreMat));
      spin.add(new Mesh(hubGeo, hubMat));
      wg.add(spin);
      this.wheels.push(wg);
      this.group.add(wg);
    }

    if (opts.ghost) {
      for (const m of this.mats) {
        m.transparent = true;
        m.opacity = 0.38;
        m.depthWrite = false;
      }
      bodyMat.emissive = new Color('#9fd8ff');
      bodyMat.emissiveIntensity = 0.35;
    }
    const cast = !!opts.shadows && !opts.ghost;
    this.group.traverse((o) => {
      (o as Mesh).castShadow = cast;
    });
  }

  /** Update from physics pose + wheel transforms (local to the car). */
  setPose(p: Vector3, q: Quaternion) {
    this.group.position.copy(p);
    this.group.quaternion.copy(q);
  }

  /** Wheels from the physics: suspension travel, steering and spin. */
  setWheels(wheels: readonly { local: Vector3; length: number; steer: number; spin: number }[]) {
    wheels.forEach((w, i) => {
      const wg = this.wheels[i];
      wg.position.copy(w.local);
      wg.position.y -= w.length;
      wg.rotation.set(0, -w.steer, 0);
      wg.children[0].rotation.x = -w.spin;
    });
  }

  /** Static wheel placement (for the ghost car). */
  placeWheelsStatic(cfg: CarConfig) {
    const hx = cfg.track / 2, hz = cfg.wheelBase / 2;
    const y = -cfg.size.h / 2 + 0.28 - cfg.suspRest + 0.06;
    [
      [-hx, -hz],
      [hx, -hz],
      [-hx, hz],
      [hx, hz],
    ].forEach(([x, z], i) => this.wheels[i].position.set(x, y, z));
  }

  dispose() {
    this.group.traverse((o) => (o as Mesh).geometry?.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}

function wedge(md: MeshData, w: number, h: number, len: number, y0: number, zFront: number, c: Color) {
  // sloped nose: low at the front, body height at the back
  const hw = w / 2;
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const fbl = v(-hw, y0, zFront), fbr = v(hw, y0, zFront), ftl = v(-hw, y0 + h * 0.55, zFront), ftr = v(hw, y0 + h * 0.55, zFront);
  const bbl = v(-hw, y0, zFront + len), bbr = v(hw, y0, zFront + len), btl = v(-hw, y0 + h + 0.27, zFront + len), btr = v(hw, y0 + h + 0.27, zFront + len);
  md.addQuadPts(fbl, fbr, ftr, ftl, c); // front (faces -z)
  md.addQuadPts(ftl, ftr, btr, btl, c); // top slope
  md.addQuadPts(fbr, bbr, btr, ftr, c); // right
  md.addQuadPts(bbl, fbl, ftl, btl, c); // left
}

function cabin(md: MeshData, wb: number, wt: number, h: number, lb: number, lt: number, y0: number, zc: number, paint: Color, glass: Color) {
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const b = [v(-wb / 2, y0, zc - lb / 2), v(wb / 2, y0, zc - lb / 2), v(wb / 2, y0, zc + lb / 2), v(-wb / 2, y0, zc + lb / 2)];
  const off = 0.15; // roof shifted back
  const t = [
    v(-wt / 2, y0 + h, zc - lt / 2 + off),
    v(wt / 2, y0 + h, zc - lt / 2 + off),
    v(wt / 2, y0 + h, zc + lt / 2 + off),
    v(-wt / 2, y0 + h, zc + lt / 2 + off),
  ];
  md.addQuadPts(b[1], b[0], t[0], t[1], glass); // windscreen (front, -z)
  md.addQuadPts(b[3], b[2], t[2], t[3], glass); // rear window
  md.addQuadPts(b[2], b[1], t[1], t[2], glass); // right side
  md.addQuadPts(b[0], b[3], t[3], t[0], glass); // left side
  md.addQuadPts(t[3], t[2], t[1], t[0], paint); // roof
}
