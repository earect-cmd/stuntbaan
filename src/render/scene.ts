import {
  ACESFilmicToneMapping,
  BackSide,
  BufferAttribute,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';

import type { ThemeDef } from '../track/themes';

export type Quality = 'low' | 'high';

const SUN_OFFSET = new Vector3(-120, 220, 90);

export const SKY = {
  zenith: new Color('#6fb2e8'),
  horizon: new Color('#dcebf2'),
  ground: new Color('#cfe5c0'),
  glow: new Color('#fbe0cf'),
};

/** Renderer, scene, lights and sky. Track and cars are added by others. */
export class GameRenderer {
  renderer: WebGLRenderer;
  scene = new Scene();
  camera = new PerspectiveCamera(62, 1, 0.5, 4000);
  sun: DirectionalLight;
  hemi: HemisphereLight;
  sky: Mesh;
  world = new Object3D();
  quality: Quality;
  private shadowTarget = new Vector3();

  constructor(public canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.type = PCFSoftShadowMap;

    this.scene.fog = new Fog(SKY.horizon.clone(), 260, 1500);
    this.scene.background = SKY.horizon.clone();

    this.hemi = new HemisphereLight(new Color('#eaf4ff'), new Color('#cfe0bf'), 1.2);
    this.scene.add(this.hemi);
    this.sun = new DirectionalLight(new Color('#fff1dc'), 2.1);
    this.sun.position.set(-120, 220, 90);
    this.sun.shadow.camera.left = -70;
    this.sun.shadow.camera.right = 70;
    this.sun.shadow.camera.top = 70;
    this.sun.shadow.camera.bottom = -70;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 600;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.sky = makeSky();
    this.scene.add(this.sky);
    this.scene.add(this.world);
    this.setQuality(quality);
    this.resize();
  }

  setQuality(q: Quality) {
    this.quality = q;
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    this.renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1));
    const shadows = q === 'high';
    this.renderer.shadowMap.enabled = shadows;
    this.sun.castShadow = shadows;
    this.sun.shadow.mapSize.set(2048, 2048);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      (this.sun.shadow as { map: unknown }).map = null;
    }
    const fog = this.scene.fog as Fog;
    fog.near = q === 'high' ? 420 : 260;
    fog.far = q === 'high' ? 1900 : 1100;
    this.camera.far = fog.far + 200;
    this.camera.updateProjectionMatrix();
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    // keep a decent horizontal view on narrow screens
    this.camera.fov = this.camera.aspect < 1.2 ? 75 : 62;
    this.camera.updateProjectionMatrix();
  }

  /** Keeps the shadow map centred on the action. */
  followShadow(p: Vector3) {
    this.shadowTarget.copy(p);
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).add(SUN_OFFSET);
  }

  render() {
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  /** Sky, fog and light colours of a landscape. */
  setTheme(th: ThemeDef) {
    SKY.zenith.set(th.sky.zenith);
    SKY.horizon.set(th.sky.horizon);
    SKY.ground.set(th.sky.ground);
    SKY.glow.set(th.sky.glow);
    (this.scene.fog as Fog).color.copy(SKY.horizon);
    (this.scene.background as Color).copy(SKY.horizon);
    paintSky(this.sky);
    this.hemi.color.set(th.hemiSky);
    this.hemi.groundColor.set(th.hemiGround);
    this.sun.color.set(th.sun);
  }

  clearWorld() {
    this.world.userData.track = undefined;
    for (const c of [...this.world.children]) {
      this.world.remove(c);
      c.traverse((o) => {
        const m = o as Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as { dispose?: () => void } | { dispose?: () => void }[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose?.());
        else mat?.dispose?.();
      });
    }
  }
}

function makeSky(): Mesh {
  const g = new SphereGeometry(3000, 24, 14);
  g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3));
  const m = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
  m.renderOrder = -1;
  m.frustumCulled = false;
  paintSky(m);
  return m;
}

/** Vertex colours of the sky dome from the current SKY colours. */
function paintSky(m: Mesh) {
  const g = m.geometry;
  const pos = g.getAttribute('position');
  const col = g.getAttribute('color') as BufferAttribute;
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 3000;
    if (y > 0) c.copy(SKY.horizon).lerp(SKY.zenith, Math.pow(Math.min(1, y * 2.2), 0.6));
    else c.copy(SKY.horizon).lerp(SKY.ground, Math.min(1, -y * 3));
    // a warm glow just around the horizon
    if (y > -0.02 && y < 0.12) c.lerp(SKY.glow, 0.45 * (1 - Math.abs(y - 0.03) / 0.09));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
}
