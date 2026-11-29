import { h, fmtTime, segmented, toast } from './dom';
import type { Settings } from '../storage/db';
import { getBest, getGhost, listUserTracks } from '../storage/db';
import type { TrackData } from '../track/types';
import { BUILTIN_TRACKS } from '../track/tracks/index';
import { validate } from '../track/route';
import { trackThumbnail } from '../editor/mapdraw';
import { DRIVERS, getDriver } from '../game/drivers';
import { CARS, carStats, getCar } from '../game/cars';
import type { RaceResult } from '../game/session';
import type { Input } from '../input/input';
import { isTouchDevice } from '../input/input';

/** Clears the overlay and shows a new screen element. */
export function show(ui: HTMLElement, el: HTMLElement) {
  ui.querySelectorAll(':scope > .screen').forEach((s) => s.remove());
  ui.append(el);
  return el;
}

export function mainMenu(ui: HTMLElement, a: { play(): void; editor(): void; settings(): void }) {
  const kb = !isTouchDevice();
  show(
    ui,
    h(
      'div',
      { class: 'screen' },
      h('h1', { class: 'title' }, 'Stuntbaan'),
      h('p', { class: 'subtitle' }, 'Loops, jumps and corkscrews — race the clock, the AI and your ghost'),
      h(
        'div',
        { class: 'menu-col' },
        h('button', { class: 'btn primary', onclick: a.play }, '▶  Play'),
        h('button', { class: 'btn', onclick: a.editor }, '🛠  Track editor'),
        h('button', { class: 'btn', onclick: a.settings }, '⚙  Settings'),
      ),
      kb
        ? h(
            'p',
            { class: 'subtitle', style: { fontSize: '14px', marginTop: '8px' } },
            'Arrows / WASD drive · Space handbrake · C camera · R reset · Esc pause',
          )
        : null,
    ),
  );
}

export async function trackSelect(ui: HTMLElement, a: { pick(t: TrackData): void; back(): void }) {
  const user = (await listUserTracks()).filter((t) => validate(t).ok);
  const all = [...BUILTIN_TRACKS, ...user];
  const cards = h('div', { class: 'cards' });
  for (const t of all) {
    const best = await getBest(t.id);
    const thumb = trackThumbnail(t, 220);
    const stars = t.builtin ? '★'.repeat(t.difficulty ?? 1) + '☆'.repeat(5 - (t.difficulty ?? 1)) : 'My track';
    const card = h(
      'div',
      { class: 'card', onclick: () => a.pick(t) },
      thumb,
      h('div', { class: 'name' }, t.name),
      h('div', { class: 'meta' }, h('span', { class: 'stars' }, stars), h('span', {}, `${t.laps} lap${t.laps > 1 ? 's' : ''}`)),
      h('div', { class: 'meta' }, h('span', {}, 'Best'), h('b', {}, fmtTime(best?.time))),
    );
    cards.append(card);
  }
  show(
    ui,
    h(
      'div',
      { class: 'screen dim' },
      h(
        'div',
        { class: 'panel', style: { maxWidth: '980px' } },
        h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, 'Choose a circuit'), h('div', { class: 'spacer' }), h('button', { class: 'btn small', onclick: a.back }, '← Back')),
        h('div', { style: { height: '10px' } }),
        cards,
      ),
    ),
  );
}

export async function opponentSelect(
  ui: HTMLElement,
  track: TrackData,
  settings: Settings,
  a: { start(ai: string | null, ghost: boolean): void; back(): void; changed(): void },
) {
  const ghost = await getGhost(track.id);
  const best = await getBest(track.id);
  const pickRow = (items: { id: string; el: HTMLElement }[], current: string, set: (id: string) => void) => {
    const row = h('div', { class: 'picks' });
    const mark = (id: string) => items.forEach((it) => it.el.classList.toggle('selected', it.id === id));
    for (const it of items) {
      it.el.addEventListener('click', () => {
        mark(it.id);
        set(it.id);
        a.changed();
      });
      row.append(it.el);
    }
    mark(current);
    return row;
  };
  const bar = (label: string, v: number) =>
    h('div', { class: 'stat' }, h('span', {}, label), h('i', {}, h('b', { style: { width: `${Math.round(v * 100)}%` } })));
  const carRow = pickRow(
    CARS.map((c) => {
      const st = carStats(c);
      return {
        id: c.id,
        el: h(
          'div',
          { class: 'pick', title: c.blurb },
          h('div', { class: 'pick-head' }, h('span', { class: 'swatch', style: { background: c.color } }), h('b', {}, c.name)),
          bar('Speed', st.speed),
          bar('Accel', st.accel),
          bar('Grip', st.grip),
          bar('Tough', st.tough),
        ),
      };
    }),
    getCar(settings.car).id,
    (id) => {
      settings.car = id;
      carInfo.textContent = getCar(id).blurb;
    },
  );
  const carInfo = h('p', { class: 'hint-text' }, getCar(settings.car).blurb);
  const oppRow = pickRow(
    DRIVERS.map((d) => ({
      id: d.id,
      el: h(
        'div',
        { class: 'pick', title: d.style },
        h('div', { class: 'pick-head' }, h('span', { class: 'swatch', style: { background: getCar(d.car).color } }), h('b', {}, d.name)),
        h('small', {}, getCar(d.car).name),
      ),
    })),
    getDriver(settings.opponent).id,
    (id) => {
      settings.opponent = id;
      oppInfo.textContent = getDriver(id).style;
    },
  );
  const oppInfo = h('p', { class: 'hint-text' }, getDriver(settings.opponent).style);
  const opt = (label: string, sub: string, ai: boolean, gh: boolean, cls = '') =>
    h(
      'button',
      {
        class: 'btn ' + cls,
        style: { flexDirection: 'column', minHeight: '84px', flex: '1 1 150px', gap: '2px' },
        disabled: gh && !ghost,
        onclick: () => a.start(ai ? getDriver(settings.opponent).id : null, gh),
      },
      h('span', {}, label),
      h('small', { style: { fontWeight: 600, fontSize: '12px', opacity: 0.8 } }, sub),
    );
  show(
    ui,
    h(
      'div',
      { class: 'screen dim' },
      h(
        'div',
        { class: 'panel' },
        h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, track.name), h('div', { class: 'spacer' }), h('button', { class: 'btn small', onclick: a.back }, '← Back')),
        h('p', { class: 'hint-text' }, `${track.laps} lap${track.laps > 1 ? 's' : ''} · Best time ${fmtTime(best?.time)}${ghost ? ` · Ghost ${fmtTime(ghost.time)}` : ' · No ghost yet'}`),
        h('h3', {}, 'Your car'),
        carRow,
        carInfo,
        h('h3', {}, 'AI opponent'),
        oppRow,
        oppInfo,
        h('h3', {}, 'Race'),
        h(
          'div',
          { class: 'row' },
          opt('Solo', 'Just you and the clock', false, false),
          opt('vs AI', 'Race the opponent above', true, false, 'primary'),
          opt('vs Ghost', ghost ? 'Your best run' : 'Finish a race first', false, true, 'sky'),
          opt('vs Both', 'AI and your ghost', true, true, 'lemon'),
        ),
      ),
    ),
  );
}

export function settingsScreen(ui: HTMLElement, s: Settings, input: Input, a: { changed(): void; back(): void; quality(q: 'low' | 'high'): void; sound(on: boolean): void }) {
  const tiltBar = h('div', { style: { width: '200px', height: '10px', background: 'rgba(45,48,71,.12)', borderRadius: '6px', position: 'relative' } });
  const dot = h('div', { style: { position: 'absolute', top: '-3px', width: '16px', height: '16px', borderRadius: '50%', background: 'var(--coral)', left: '92px' } });
  tiltBar.append(dot);
  const sens = h('input', { type: 'range', min: '8', max: '40', step: '1', value: String(s.tiltSensitivity) }) as HTMLInputElement;
  sens.addEventListener('input', () => {
    s.tiltSensitivity = Number(sens.value);
    a.changed();
  });
  const tiltRows = h(
    'div',
    {},
    h(
      'div',
      { class: 'setting' },
      h('label', {}, 'Tilt'),
      h(
        'button',
        {
          class: 'btn small mint',
          onclick: async () => {
            const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
            if (DOE?.requestPermission) await DOE.requestPermission().catch(() => 'denied');
            input.calibrate();
            a.changed();
            toast('Straight ahead set');
          },
        },
        'Calibrate: this is straight',
      ),
      tiltBar,
    ),
    h('div', { class: 'setting' }, h('label', {}, 'Tilt sensitivity'), h('span', { class: 'hint-text' }, 'high'), sens, h('span', { class: 'hint-text' }, 'low')),
    window.isSecureContext
      ? null
      : h('p', { class: 'hint-text' }, '⚠ Phones only allow tilt steering on a secure (https) page. Use the installed game or "npm run dev:https".'),
  );
  const updateTiltVis = () => (tiltRows.style.display = s.control === 'tilt' ? '' : 'none');
  updateTiltVis();
  let raf = 0;
  const tick = () => {
    dot.style.left = `${92 + input.tiltSteer() * 92}px`;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  const back = () => {
    cancelAnimationFrame(raf);
    a.back();
  };
  show(
    ui,
    h(
      'div',
      { class: 'screen dim' },
      h(
        'div',
        { class: 'panel' },
        h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, 'Settings'), h('div', { class: 'spacer' }), h('button', { class: 'btn small primary', onclick: back }, 'Done')),
        h(
          'div',
          { class: 'setting' },
          h('label', {}, 'Phone controls'),
          segmented<string>(
            [
              ['buttons', 'Buttons'],
              ['tilt', 'Tilt to steer'],
            ],
            s.control,
            (v) => {
              s.control = v as Settings['control'];
              if (v === 'tilt') {
                const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
                DOE?.requestPermission?.().catch(() => 'denied');
              }
              updateTiltVis();
              a.changed();
            },
          ),
        ),
        tiltRows,
        h(
          'div',
          { class: 'setting' },
          h('label', {}, 'Graphics'),
          segmented<string>(
            [
              ['low', 'Fast (low)'],
              ['high', 'Pretty (high)'],
            ],
            s.quality,
            (v) => {
              s.quality = v as Settings['quality'];
              a.quality(s.quality);
              a.changed();
            },
          ),
        ),
        h(
          'div',
          { class: 'setting' },
          h('label', {}, 'Sound'),
          segmented<string>(
            [
              ['on', 'On'],
              ['off', 'Off'],
            ],
            s.sound ? 'on' : 'off',
            (v) => {
              s.sound = v === 'on';
              a.sound(s.sound);
              a.changed();
            },
          ),
        ),
        h(
          'div',
          { class: 'setting' },
          h('label', {}, 'Camera'),
          segmented<number>(
            [
              [0, 'Chase'],
              [1, 'Bumper'],
              [2, 'Trackside'],
            ],
            s.camera,
            (v) => {
              s.camera = v as Settings['camera'];
              a.changed();
            },
          ),
        ),
        h(
          'div',
          { class: 'setting' },
          h('label', {}, 'Loop assist'),
          segmented<string>(
            [
              ['on', 'On'],
              ['off', 'Off'],
            ],
            s.assist ? 'on' : 'off',
            (v) => {
              s.assist = v === 'on';
              a.changed();
            },
          ),
          h('div', { class: 'hint-text' }, 'Helps steering inside loops and corkscrews. Speed is always up to you.'),
        ),
        h(
          'p',
          { class: 'hint-text' },
          'Keyboard: ',
          h('span', { class: 'kbd' }, '↑↓←→'),
          ' or ',
          h('span', { class: 'kbd' }, 'WASD'),
          ' drive · ',
          h('span', { class: 'kbd' }, 'Space'),
          ' handbrake · ',
          h('span', { class: 'kbd' }, 'C'),
          ' camera · ',
          h('span', { class: 'kbd' }, 'R'),
          ' back to last checkpoint · ',
          h('span', { class: 'kbd' }, 'Esc'),
          ' pause · ',
          h('span', { class: 'kbd' }, 'M'),
          ' sound. Gamepads work too.',
        ),
      ),
    ),
  );
}

export function pauseScreen(ui: HTMLElement, a: { resume(): void; restart(): void; settings(): void; quit(): void; quitLabel: string }) {
  show(
    ui,
    h(
      'div',
      { class: 'screen dim' },
      h('h1', { class: 'title' }, 'Paused'),
      h(
        'div',
        { class: 'menu-col' },
        h('button', { class: 'btn primary', onclick: a.resume }, '▶  Resume'),
        h('button', { class: 'btn', onclick: a.restart }, '↻  Restart'),
        h('button', { class: 'btn', onclick: a.settings }, '⚙  Settings'),
        h('button', { class: 'btn', onclick: a.quit }, a.quitLabel),
      ),
    ),
  );
}

export function resultsScreen(
  ui: HTMLElement,
  r: RaceResult,
  opts: { hadAI: boolean; testDrive: boolean },
  a: { retry(): void; menu(): void; saveGhost(): Promise<void> },
) {
  const ghostRow = h('div', { class: 'row center' });
  const fillGhost = () => {
    ghostRow.replaceChildren(
      h('span', { style: { fontWeight: 700 } }, 'Save this run as your ghost?'),
      h(
        'button',
        {
          class: 'btn small mint',
          onclick: async () => {
            await a.saveGhost();
            ghostRow.replaceChildren(h('span', { class: 'hint-text' }, '👻 Ghost saved'));
          },
        },
        'Yes',
      ),
      h('button', { class: 'btn small', onclick: () => ghostRow.replaceChildren(h('span', { class: 'hint-text' }, 'Ghost not saved')) }, 'No'),
    );
  };
  fillGhost();
  let verdict = '';
  if (opts.hadAI) verdict = r.position === 1 ? '🏆 You beat the AI!' : `The AI won${r.aiTime ? ` (${fmtTime(r.aiTime)})` : ''}`;
  show(
    ui,
    h(
      'div',
      { class: 'screen dim' },
      h(
        'div',
        { class: 'panel', style: { maxWidth: '520px', textAlign: 'center' } },
        h('h2', {}, 'Finished!'),
        r.newRecord ? h('div', { class: 'new-record' }, '★ New best time') : null,
        h('div', { class: 'results-time' }, fmtTime(r.time)),
        verdict ? h('p', { style: { fontWeight: 800, margin: '4px 0 10px' } }, verdict) : null,
        h(
          'div',
          { class: 'kv', style: { justifyContent: 'center', margin: '8px auto 14px', width: 'max-content' } },
          h('span', {}, 'Best lap'),
          h('span', {}, fmtTime(r.bestLap)),
          h('span', {}, 'Previous best'),
          h('span', {}, fmtTime(r.previousBest)),
          h('span', {}, 'Crashes'),
          h('span', {}, String(r.crashes)),
        ),
        ghostRow,
        h('div', { style: { height: '14px' } }),
        h(
          'div',
          { class: 'row center' },
          h('button', { class: 'btn primary', onclick: a.retry }, '↻  Race again'),
          h('button', { class: 'btn', onclick: a.menu }, opts.testDrive ? '🛠  Back to editor' : '☰  Menu'),
        ),
      ),
    ),
  );
}
