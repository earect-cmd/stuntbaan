import './ui/styles.css';
import { Vector3 } from 'three';
import { initRapier } from './physics/rapier';
import { GameRenderer } from './render/scene';
import { buildTrackVisuals } from './render/trackMesh';
import { getTheme } from './track/themes';
import { buildTrack } from './track/builder';
import { BUILTIN_TRACKS } from './track/tracks/index';
import type { TrackData } from './track/types';
import { TILE } from './core/constants';
import { Sound } from './audio/sound';
import { Input, isTouchDevice } from './input/input';
import { loadSettings, saveSettings, Settings } from './storage/db';
import { getDriver } from './game/drivers';
import { AppContext, RaceResult, RaceSession, RaceSetup } from './game/session';
import { h, toast } from './ui/dom';
import { mainMenu, opponentSelect, pauseScreen, resultsScreen, settingsScreen, show, trackSelect } from './ui/screens';
import { openEditor } from './editor/editor';

type State = 'menu' | 'race' | 'editor';

class App implements AppContext {
  renderer: GameRenderer;
  sound = new Sound();
  input: Input;
  settings: Settings;
  ui: HTMLElement;
  private state: State = 'menu';
  private session: RaceSession | null = null;
  private editor: { close(): void } | null = null;
  private editorRoot: HTMLElement;
  private orbit = { center: new Vector3(450, 0, 450), radius: 330, angle: 0 };
  private last = performance.now();

  constructor(root: HTMLElement) {
    this.settings = loadSettings();
    const canvas = h('canvas', { class: 'game' });
    this.ui = h('div', { class: 'layer' });
    this.editorRoot = h('div', { class: 'layer', style: { display: 'none' } });
    root.append(canvas, this.ui, this.editorRoot, rotateHint());
    this.renderer = new GameRenderer(canvas, this.settings.quality);
    this.input = new Input(this.settings);
    this.sound.enabled = this.settings.sound;
    window.addEventListener('resize', () => this.renderer.resize());
    // audio needs a user gesture before it may start
    const unlock = () => this.sound.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.session?.pause();
        this.sound.quiet();
      }
    });
  }

  saveSettings() {
    saveSettings(this.settings);
  }

  start() {
    this.showBackdrop(BUILTIN_TRACKS[0]);
    this.toMenu();
    const loop = (t: number) => {
      const dt = Math.min(0.1, (t - this.last) / 1000);
      this.last = t;
      this.frame(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private frame(dt: number) {
    if (this.state === 'race' && this.session) {
      this.session.frame(dt);
    } else if (this.state === 'menu') {
      // slow orbit around the circuit behind the menus
      const o = this.orbit;
      o.angle += dt * 0.05;
      const cam = this.renderer.camera;
      cam.up.set(0, 1, 0);
      cam.position.set(o.center.x + Math.cos(o.angle) * o.radius, 130, o.center.z + Math.sin(o.angle) * o.radius);
      cam.lookAt(o.center);
      this.renderer.followShadow(o.center);
      this.renderer.render();
    }
  }

  private showBackdrop(track: TrackData, built = buildTrack(track)) {
    // coming back from a race on this circuit: its landscape is already there
    if (this.renderer.world.userData.track !== track) {
      this.renderer.clearWorld();
      this.renderer.setTheme(getTheme(track.theme));
      this.renderer.world.add(buildTrackVisuals(built, this.renderer.quality));
      this.renderer.world.userData.track = track;
    }
    const pl = built.validation.placements;
    if (pl.length) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const p of pl)
        for (const [i, j] of p.cells) {
          minX = Math.min(minX, i);
          maxX = Math.max(maxX, i + 1);
          minZ = Math.min(minZ, j);
          maxZ = Math.max(maxZ, j + 1);
        }
      this.orbit.center.set(((minX + maxX) / 2) * TILE, 0, ((minZ + maxZ) / 2) * TILE);
      this.orbit.radius = Math.max(220, Math.max(maxX - minX, maxZ - minZ) * TILE * 0.85);
    }
  }

  // ------------------------------------------------------------ menus
  toMenu() {
    this.state = 'menu';
    this.sound.quiet();
    mainMenu(this.ui, {
      play: () => {
        this.enterFullscreen();
        void this.toTrackSelect();
      },
      editor: () => {
        this.enterFullscreen();
        this.toEditor();
      },
      settings: () => this.toSettings(() => this.toMenu()),
    });
  }

  private async toTrackSelect() {
    await trackSelect(this.ui, {
      pick: (t) => void this.toOpponent(t),
      back: () => this.toMenu(),
    });
  }

  private async toOpponent(t: TrackData) {
    await opponentSelect(this.ui, t, this.settings, {
      start: (ai, ghost) => void this.startRace({ track: t, ai, ghost }),
      back: () => void this.toTrackSelect(),
      changed: () => this.saveSettings(),
    });
  }

  private toSettings(back: () => void) {
    settingsScreen(this.ui, this.settings, this.input, {
      changed: () => this.saveSettings(),
      back,
      quality: (q) => {
        this.renderer.setQuality(q);
        toast(q === 'high' ? 'Pretty graphics (shadows on)' : 'Fast graphics');
      },
      sound: (on) => this.sound.setEnabled(on),
    });
  }

  private enterFullscreen() {
    if (!isTouchDevice()) return;
    const standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
    const el = document.documentElement as HTMLElement & { requestFullscreen?: (o?: object) => Promise<void> };
    const lock = () => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {});
    if (!standalone && !document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(lock).catch(() => {});
    else lock();
  }

  // ------------------------------------------------------------ race
  private async startRace(setup: RaceSetup) {
    this.session?.dispose();
    this.session = null;
    show(this.ui, h('div', { class: 'screen' }, h('div', { class: 'title', style: { fontSize: '40px' } }, 'Loading…')));
    await new Promise((r) => setTimeout(r, 30));
    const s = new RaceSession(this, setup);
    try {
      await s.start();
    } catch (e) {
      console.error(e);
      toast('This circuit cannot be raced: ' + (e as Error).message, 3000);
      if (setup.testDrive) this.toEditor(setup.track);
      else this.toMenu();
      return;
    }
    this.ui.querySelectorAll(':scope > .screen').forEach((x) => x.remove());
    this.session = s;
    this.state = 'race';
    s.onPause = () => this.showPause();
    s.onFinish = (r) => this.showResults(r);
  }

  private showPause() {
    const s = this.session!;
    pauseScreen(this.ui, {
      resume: () => {
        this.ui.querySelectorAll(':scope > .screen').forEach((x) => x.remove());
        s.resume();
      },
      restart: () => void this.startRace(s.setup),
      settings: () =>
        this.toSettings(() => {
          this.showPause();
        }),
      quit: () => this.leaveRace(),
      quitLabel: s.setup.testDrive ? '🛠  Back to editor' : '☰  Quit to menu',
    });
  }

  private showResults(r: RaceResult) {
    const s = this.session!;
    resultsScreen(
      this.ui,
      r,
      { hadAI: s.setup.ai !== null, testDrive: !!s.setup.testDrive, aiName: s.setup.ai !== null ? getDriver(s.setup.ai).name : undefined },
      {
        retry: () => void this.startRace(s.setup),
        menu: () => this.leaveRace(),
        saveGhost: async () => {
          if (r.ghost) await RaceSession.storeGhost(r.ghost);
        },
      },
    );
  }

  private leaveRace() {
    const s = this.session;
    this.session = null;
    s?.dispose();
    if (s?.setup.testDrive) {
      this.toEditor(s.setup.track);
      return;
    }
    if (s) this.showBackdrop(s.setup.track, s.built);
    this.toMenu();
  }

  // ------------------------------------------------------------ editor
  private toEditor(track?: TrackData) {
    this.state = 'editor';
    this.sound.quiet();
    this.ui.querySelectorAll(':scope > .screen').forEach((x) => x.remove());
    this.editorRoot.style.display = '';
    this.editor = openEditor(
      this.editorRoot,
      {
        testDrive: (t) => {
          this.closeEditor();
          void this.startRace({ track: t, ai: null, ghost: false, testDrive: true });
        },
        exit: () => {
          this.closeEditor();
          this.toMenu();
        },
      },
      track,
    );
  }

  private closeEditor() {
    this.editor?.close();
    this.editor = null;
    this.editorRoot.style.display = 'none';
    this.editorRoot.replaceChildren();
  }
}

function rotateHint() {
  return h('div', { class: 'rotate-hint' }, h('div', { class: 'phone' }), 'Turn your phone sideways to play');
}

async function boot() {
  const root = document.getElementById('app')!;
  const loading = h('div', { class: 'loading' }, 'Stuntbaan…');
  document.body.append(loading);
  await initRapier();
  const app = new App(root);
  app.start();
  loading.remove();
  (window as unknown as { __app: App }).__app = app;
}

void boot();
