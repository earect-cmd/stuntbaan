import { AmbientLight, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer, ACESFilmicToneMapping } from 'three';
import type { CarConfig } from '../game/cars';
import { CarModel } from './carMesh';

/**
 * "Photos" of the cars for the car picker: each car's real 3D model rendered
 * once in a small studio (three-quarter front view), cached as an image.
 */
const cache = new Map<string, string>();

export function carPhotos(cars: CarConfig[], w = 320, h = 180): Map<string, string> {
  const todo = cars.filter((c) => !cache.has(c.id));
  if (todo.length) {
    let renderer: WebGLRenderer | null = null;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setSize(w, h, false);
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.toneMapping = ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.95;
      renderer.setClearColor(new Color('#000000'), 0);
      const scene = new Scene();
      scene.add(new HemisphereLight(new Color('#f2f7ff'), new Color('#d9cfc0'), 1.4));
      scene.add(new AmbientLight(new Color('#ffffff'), 0.25));
      const sun = new DirectionalLight(new Color('#fff1dc'), 2.2);
      sun.position.set(-4, 7, -5);
      scene.add(sun);
      const cam = new PerspectiveCamera(30, w / h, 0.1, 100);
      for (const cfg of todo) {
        const model = new CarModel(cfg);
        model.placeWheelsStatic(cfg);
        scene.add(model.group);
        // frame the car: three-quarter view from the front left
        const dist = Math.max(cfg.size.l, cfg.size.w * 2) * 1.22 + 1;
        cam.position.set(-dist * 0.62, dist * 0.32, -dist * 0.78);
        cam.lookAt(0, -0.15, 0.1);
        renderer.render(scene, cam);
        cache.set(cfg.id, canvas.toDataURL('image/png'));
        scene.remove(model.group);
        model.dispose();
      }
    } catch {
      // no WebGL (very old phone): the picker simply shows no photos
    } finally {
      renderer?.dispose();
      renderer?.forceContextLoss();
    }
  }
  const out = new Map<string, string>();
  for (const c of cars) {
    const u = cache.get(c.id);
    if (u) out.set(c.id, u);
  }
  return out;
}
