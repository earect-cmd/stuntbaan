import { fmtGap, fmtTime, h } from './dom';

export interface HudOptions {
  laps: number;
  opponents: string[];
  onCamera(): void;
  onPause(): void;
  onSound(): void;
  sound: boolean;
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
