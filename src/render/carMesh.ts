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
    // lower body: slightly tapered nose
    const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: Color) =>
      md.addBox(new Matrix4().makeTranslation(x, y, z), sx, sy, sz, c, false);
    box(0, yb + 0.25, 0.15, w, 0.5, l - 0.3, paint);
    // nose wedge
    wedge(md, w * 0.96, 0.42, 0.62, yb + 0.04, -l / 2 + 0.15, paint);
    // cabin
    cabin(md, w * 0.86, w * 0.7, 0.5, 1.9, 1.35, yb + 0.5, 0.25, paint, glass);
    // stripe + spoiler
    box(0, yb + 0.505, -0.3, 0.42, 0.02, l * 0.62, accent);
    box(0, yb + 0.78, l / 2 - 0.2, w * 0.9, 0.08, 0.38, accent);
    box(-w * 0.35, yb + 0.62, l / 2 - 0.2, 0.08, 0.26, 0.2, dark);
    box(w * 0.35, yb + 0.62, l / 2 - 0.2, 0.08, 0.26, 0.2, dark);
    // lights
    box(-w * 0.32, yb + 0.33, -l / 2 + 0.12, 0.42, 0.14, 0.06, light);
    box(w * 0.32, yb + 0.33, -l / 2 + 0.12, 0.42, 0.14, 0.06, light);
    box(-w * 0.32, yb + 0.38, l / 2 + 0.01, 0.46, 0.12, 0.04, tail);
    box(w * 0.32, yb + 0.38, l / 2 + 0.01, 0.46, 0.12, 0.04, tail);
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
        m.color.multiplyScalar(1);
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
  setPose(p: Vector3, q: Quaternion, wheels?: { local: Vector3; steer: number; spin: number }[]) {
    this.group.position.copy(p);
    this.group.quaternion.copy(q);
    if (wheels) {
      wheels.forEach((w, i) => {
        const wg = this.wheels[i];
        wg.position.copy(w.local);
        wg.rotation.set(0, -w.steer, 0);
        wg.children[0].rotation.x = -w.spin;
      });
    }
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
