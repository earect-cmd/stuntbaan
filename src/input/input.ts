import type { Controls } from '../physics/vehicle';
import type { Settings } from '../storage/db';

export type Action = 'camera' | 'reset' | 'pause' | 'sound';

/**
 * Collects input from keyboard, on-screen buttons, phone tilt and gamepad
 * and turns it into one set of car controls.
 */
export class Input {
  private keys = new Set<string>();
  private touch = { left: false, right: false, gas: false, brake: false, hb: false };
  private steerKb = 0;
  private tiltRaw = 0;
  private tiltSmooth = 0;
  private tiltOk = false;
  private padPrev: boolean[] = [];
  onAction: (a: Action) => void = () => {};
  touchLayer: HTMLElement | null = null;
  private listeners: [EventTarget, string, EventListener][] = [];

  constructor(public settings: Settings) {
    this.on(window, 'keydown', (e) => this.key(e as KeyboardEvent, true));
    this.on(window, 'keyup', (e) => this.key(e as KeyboardEvent, false));
    this.on(window, 'blur', () => this.keys.clear());
    this.on(window, 'deviceorientation', (e) => this.orient(e as DeviceOrientationEvent));
  }

  private on(t: EventTarget, ev: string, fn: EventListener) {
    t.addEventListener(ev, fn, { passive: false } as AddEventListenerOptions);
    this.listeners.push([t, ev, fn]);
  }

  private key(e: KeyboardEvent, down: boolean) {
    const k = e.code;
    if (down && !e.repeat) {
      if (k === 'KeyC') this.onAction('camera');
      if (k === 'KeyR') this.onAction('reset');
      if (k === 'Escape' || k === 'KeyP') this.onAction('pause');
      if (k === 'KeyM') this.onAction('sound');
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
    if (down) this.keys.add(k);
    else this.keys.delete(k);
  }

  private orient(e: DeviceOrientationEvent) {
    if (e.beta === null || e.gamma === null) return;
    const angle = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) as number;
    let v: number;
    if (angle === 90) v = e.beta;
    else if (angle === 270 || angle === -90) v = -e.beta;
    else v = e.gamma;
    this.tiltRaw = v;
    this.tiltOk = true;
  }

  get hasTilt() {
    return this.tiltOk;
  }

  /** Normalised tilt steering (-1..1) for the settings preview. */
  tiltSteer(): number {
    return Math.max(-1, Math.min(1, (this.tiltRaw - this.settings.tiltCenter) / Math.max(4, this.settings.tiltSensitivity)));
  }

  /** "Current position = straight ahead". */
  calibrate(): number {
    this.settings.tiltCenter = this.tiltRaw;
    return this.tiltRaw;
  }

  /** Creates the on-screen buttons (phone) inside `layer`. */
  attachTouch(layer: HTMLElement) {
    this.detachTouch();
    const tilt = this.settings.control === 'tilt';
    const el = document.createElement('div');
    el.className = 'touch';
    el.innerHTML = `
      <div class="pad left">${tilt ? '<div class="tbtn hb" data-k="hb">BRAKE<br>HAND</div>' : '<div class="tbtn" data-k="left">◀</div><div class="tbtn" data-k="right">▶</div>'}</div>
      <div class="pad right">${tilt ? '' : '<div class="tbtn hb" data-k="hb">HAND</div>'}<div class="tbtn brake" data-k="brake">▼</div><div class="tbtn gas" data-k="gas">▲</div></div>`;
    layer.appendChild(el);
    this.touchLayer = el;
    const active = new Map<number, string>();
    const update = () => {
      const on = new Set(active.values());
      for (const k of Object.keys(this.touch) as (keyof typeof this.touch)[]) this.touch[k] = on.has(k);
      el.querySelectorAll<HTMLElement>('.tbtn').forEach((b) => b.classList.toggle('on', on.has(b.dataset.k!)));
    };
    const hit = (x: number, y: number) => {
      const t = document.elementFromPoint(x, y) as HTMLElement | null;
      return t?.closest<HTMLElement>('.tbtn')?.dataset.k;
    };
    const down = (e: PointerEvent) => {
      const k = hit(e.clientX, e.clientY);
      if (!k) return;
      e.preventDefault();
      active.set(e.pointerId, k);
      update();
    };
    const move = (e: PointerEvent) => {
      if (!active.has(e.pointerId)) return;
      const k = hit(e.clientX, e.clientY);
      // sliding a thumb from one button onto the next works
      if (k) active.set(e.pointerId, k);
      update();
    };
    const up = (e: PointerEvent) => {
      active.delete(e.pointerId);
      update();
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.cleanupTouch = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      el.remove();
    };
  }
  private cleanupTouch: (() => void) | null = null;

  detachTouch() {
    this.cleanupTouch?.();
    this.cleanupTouch = null;
    this.touchLayer = null;
    for (const k of Object.keys(this.touch) as (keyof typeof this.touch)[]) this.touch[k] = false;
  }

  /** Current controls; call once per frame. */
  read(dt: number): Controls {
    const k = this.keys;
    let throttle = k.has('ArrowUp') || k.has('KeyW') || this.touch.gas ? 1 : 0;
    let brake = k.has('ArrowDown') || k.has('KeyS') || this.touch.brake ? 1 : 0;
    let handbrake = k.has('Space') || this.touch.hb;
    const l = k.has('ArrowLeft') || k.has('KeyA') || this.touch.left;
    const r = k.has('ArrowRight') || k.has('KeyD') || this.touch.right;
    const target = (r ? 1 : 0) - (l ? 1 : 0);
    // digital steering ramps up smoothly, returns faster
    const rate = target === 0 || Math.sign(target) !== Math.sign(this.steerKb) ? 7 : 3.5;
    const d = target - this.steerKb;
    this.steerKb += Math.max(-rate * dt, Math.min(rate * dt, d));
    let steer = this.steerKb;

    if (this.settings.control === 'tilt' && this.tiltOk && !l && !r) {
      // light low-pass filter: phone sensors are noisy, raw values make the car twitch
      this.tiltSmooth += (this.tiltRaw - this.tiltSmooth) * (1 - Math.exp(-dt * 12));
      const v = (this.tiltSmooth - this.settings.tiltCenter) / Math.max(4, this.settings.tiltSensitivity);
      steer = Math.max(-1, Math.min(1, v));
      // small dead zone for driving straight
      if (Math.abs(steer) < 0.04) steer = 0;
    }

    // gamepad
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const ax = p.axes[0] ?? 0;
      if (Math.abs(ax) > 0.12) steer = Math.max(-1, Math.min(1, ax));
      const b = p.buttons;
      const rt = b[7]?.value ?? 0, lt = b[6]?.value ?? 0;
      if (rt > 0.05 || b[0]?.pressed) throttle = Math.max(throttle, b[0]?.pressed ? 1 : rt);
      if (lt > 0.05 || b[1]?.pressed) brake = Math.max(brake, b[1]?.pressed ? 1 : lt);
      if (b[2]?.pressed) handbrake = true;
      const pressed = (i: number) => !!b[i]?.pressed && !this.padPrev[i];
      if (pressed(3)) this.onAction('camera');
      if (pressed(9)) this.onAction('pause');
      if (pressed(8)) this.onAction('reset');
      this.padPrev = b.map((x) => x.pressed);
      break;
    }
    return { throttle, brake, steer, handbrake };
  }

  dispose() {
    this.detachTouch();
    for (const [t, ev, fn] of this.listeners) t.removeEventListener(ev, fn);
  }
}

export function isTouchDevice(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
}
