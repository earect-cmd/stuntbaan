import { fmtGap, fmtTime, h } from './dom';

export interface HudOptions {
  laps: number;
  opponents: string[];
  /** optional portrait (image URL) per opponent name */
  portraits?: Record<string, string>;
  onCamera(): void;
  onPause(): void;
  onSound(): void;
  sound: boolean;
}

export interface MapDot {
  x: number;
  z: number;
  color: string;
  /** the player's own car is drawn larger */
  me?: boolean;
  faint?: boolean;
}

export interface HudState {
  speed: number;
  rpm: number;
  gear: number;
  time: number;
  lap: number;
  lapTime: number;
  hint: '' | 'missed' | 'wrong';
}

/** Heads-up display: speed, times, lap, position vs opponents, messages. */
export class Hud {
  root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private centerTimer = 0;
  private flashTimer = 0;
  private soundBtn: HTMLButtonElement;
  private oppEls: HTMLElement[] = [];
  private last = 0;
  private map: HTMLCanvasElement;
  private mapBg: HTMLCanvasElement | null = null;
  private mapTf = { ox: 0, oz: 0, k: 1, size: 0 };
  fmt = fmtTime;

  constructor(parent: HTMLElement, private o: HudOptions) {
    const chip = (key: string, label: string, cls = '') => {
      const v = h('span', {}, '');
      this.el[key] = v;
      return h('div', { class: 'chip ' + cls }, h('small', {}, label), v);
    };
    this.soundBtn = h('button', { class: 'btn', title: 'Sound (M)', onclick: () => o.onSound() }, o.sound ? '🔊' : '🔇') as HTMLButtonElement;
    const speedV = h('div', { class: 'v' }, '0');
    const rpmBar = h('div', {});
    this.el.speed = speedV;
    this.el.rpm = rpmBar;
    this.el.gear = h('span', {}, '1');
    this.el.center = h('div', { class: 'center-msg', style: { opacity: '0' } }, '');
    this.el.flash = h('div', { class: 'center-msg small', style: { opacity: '0' } }, '');
    const tr = h('div', { class: 'tr' }, chip('best', 'Best'));
    for (const name of o.opponents) {
      const c = chip('opp_' + name, name);
      const pic = o.portraits?.[name];
      if (pic) {
        const img = new Image();
        img.src = pic;
        img.className = 'chip-face';
        img.alt = '';
        c.prepend(img);
      }
      c.title = 'Position of this opponent and the time gap at the last checkpoint';
      this.oppEls.push(c);
      tr.append(c);
    }
    this.root = h(
      'div',
      { class: 'hud' },
      h('div', { class: 'tl' }, chip('time', 'Time', 'big'), chip('lap', 'Lap'), chip('lapTime', 'Lap time')),
      tr,
      h(
        'div',
        { class: 'hud-buttons' },
        h('button', { class: 'btn', title: 'Pause (Esc)', onclick: () => o.onPause() }, '❚❚'),
        h('button', { class: 'btn', title: 'Camera (C)', onclick: () => o.onCamera() }, '🎥'),
        this.soundBtn,
      ),
      h('div', { class: 'speedo' }, speedV, h('div', { class: 'u' }, 'KM/H · GEAR ', this.el.gear), h('div', { class: 'rpm' }, rpmBar)),
      this.el.center,
      this.el.flash,
    );
    this.map = h('canvas', { class: 'minimap' }) as HTMLCanvasElement;
    this.root.append(this.map);
    parent.append(this.root);
  }

  update(s: HudState) {
    const now = performance.now();
    this.el.rpm.style.width = `${Math.min(100, s.rpm * 100).toFixed(0)}%`;
    if (now - this.last < 66) return; // text updates ~15 times per second
    this.last = now;
    this.el.speed.textContent = Math.round(s.speed).toString();
    this.el.gear.textContent = String(s.gear);
    this.el.time.textContent = fmtTime(s.time);
    this.el.lap.textContent = `${s.lap} / ${this.o.laps}`;
    this.el.lapTime.textContent = fmtTime(s.lapTime);
    if (s.hint && this.el.center.style.opacity === '0') {
      this.el.flash.textContent = s.hint === 'wrong' ? 'Wrong way!' : 'Missed a checkpoint — drive back!';
      this.el.flash.style.opacity = '1';
      clearTimeout(this.flashTimer);
      this.flashTimer = window.setTimeout(() => (this.el.flash.style.opacity = '0'), 600);
    }
  }

  /**
   * Minimap: draws the circuit once (north up), then only the car dots move.
   * `road` is the driving line in world x/z, `start` the start/finish point.
   */
  setMap(road: { x: number; z: number }[], start: { x: number; z: number }) {
    const cssSize = this.map.clientWidth || 150;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = Math.round(cssSize * dpr);
    this.map.width = this.map.height = size;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of road) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      z0 = Math.min(z0, p.z);
      z1 = Math.max(z1, p.z);
    }
    const pad = size * 0.12;
    const k = (size - pad * 2) / Math.max(x1 - x0, z1 - z0, 1);
    this.mapTf = { ox: pad + ((size - pad * 2) - (x1 - x0) * k) / 2 - x0 * k, oz: pad + ((size - pad * 2) - (z1 - z0) * k) / 2 - z0 * k, k, size };
    const bg = document.createElement('canvas');
    bg.width = bg.height = size;
    const c = bg.getContext('2d')!;
    const tf = this.mapTf;
    c.lineJoin = c.lineCap = 'round';
    const path = () => {
      c.beginPath();
      road.forEach((p, i) => (i ? c.lineTo(p.x * tf.k + tf.ox, p.z * tf.k + tf.oz) : c.moveTo(p.x * tf.k + tf.ox, p.z * tf.k + tf.oz)));
      c.closePath();
    };
    path();
    c.strokeStyle = 'rgba(45, 48, 71, 0.85)';
    c.lineWidth = Math.max(5, size * 0.055);
    c.stroke();
    path();
    c.strokeStyle = '#f7f3ea';
    c.lineWidth = Math.max(2.5, size * 0.028);
    c.stroke();
    // start / finish
    c.fillStyle = '#2f3245';
    c.beginPath();
    c.arc(start.x * tf.k + tf.ox, start.z * tf.k + tf.oz, size * 0.035, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(start.x * tf.k + tf.ox, start.z * tf.k + tf.oz, size * 0.018, 0, Math.PI * 2);
    c.fill();
    this.mapBg = bg;
  }

  updateMap(dots: MapDot[]) {
    if (!this.mapBg) return;
    const c = this.map.getContext('2d')!;
    const tf = this.mapTf;
    c.clearRect(0, 0, tf.size, tf.size);
    c.drawImage(this.mapBg, 0, 0);
    // own car last, so it is always on top
    for (const d of [...dots].sort((a, b) => Number(!!a.me) - Number(!!b.me))) {
      const r = tf.size * (d.me ? 0.05 : 0.038);
      c.globalAlpha = d.faint ? 0.6 : 1;
      c.fillStyle = d.color;
      c.strokeStyle = 'white';
      c.lineWidth = Math.max(1.5, tf.size * 0.014);
      c.beginPath();
      c.arc(d.x * tf.k + tf.ox, d.z * tf.k + tf.oz, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  setBest(t: number | undefined) {
    this.el.best.textContent = fmtTime(t);
  }

  setOpponents(list: { name: string; ahead: boolean; gap: number | null }[]) {
    for (const o of list) {
      const v = this.el['opp_' + o.name];
      if (!v) continue;
      v.textContent = `${o.ahead ? 'ahead' : 'behind'}${o.gap !== null ? '  ' + fmtGap(o.gap) + 's' : ''}`;
      const chip = v.parentElement!;
      chip.classList.toggle('good', !o.ahead);
      chip.classList.toggle('bad', o.ahead);
    }
  }

  setSound(on: boolean) {
    this.soundBtn.textContent = on ? '🔊' : '🔇';
  }

  center(text: string, ms = 800) {
    this.el.center.textContent = text;
    this.el.center.style.opacity = '1';
    clearTimeout(this.centerTimer);
    this.centerTimer = window.setTimeout(() => (this.el.center.style.opacity = '0'), ms);
  }

  flash(text: string, ms = 1300) {
    this.el.flash.textContent = text;
    this.el.flash.style.opacity = '1';
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => (this.el.flash.style.opacity = '0'), ms);
  }

  dispose() {
    clearTimeout(this.centerTimer);
    clearTimeout(this.flashTimer);
    this.root.remove();
  }
}
