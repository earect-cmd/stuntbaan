// End-to-end browser test: drives the real game in Microsoft Edge (headless)
// and saves screenshots. Start the dev server first (npm run dev), then:
//   node scripts/e2e.mjs [url]
import puppeteer from 'puppeteer-core';
import { mkdirSync, existsSync } from 'node:fs';

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome'].find((p) => existsSync(p));
const URL = process.argv[2] ?? 'http://localhost:5173/';
const OUT = 'scratch/shots';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
};

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  protocolTimeout: 900000,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--no-first-run'],
});

async function newPage(viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.errors = [];
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__app, { timeout: 60000 });
  await sleep(500);
  return page;
}
const raceTime = (page, t, timeout = 90000) => page.waitForFunction((t) => window.__app.session && window.__app.session.race.time > t, { timeout, polling: 100 }, t);
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
const state = (page) =>
  page.evaluate(() => {
    const s = window.__app.session;
    if (!s) return null;
    const p = s.race.player;
    return { t: s.race.time, speed: p.vehicle.speed * 3.6, cp: p.cp, lap: p.lap, crashes: p.crashes, finished: p.finished, ai: s.race.opponent ? s.race.opponent.cp : -1 };
  });

// ------------------------------------------------------------ laptop
{
  const page = await newPage({ width: 1280, height: 720 });
  await shot(page, '01-menu');
  check('main menu shows Play / Editor / Settings', !!(await page.$('::-p-text(Play)')) && !!(await page.$('::-p-text(Track editor)')) && !!(await page.$('::-p-text(Settings)')));

  await page.click('::-p-text(Settings)');
  await page.waitForSelector('.panel');
  await shot(page, '02-settings');
  await page.click('::-p-text(Done)');

  await page.click('::-p-text(Play)');
  await page.waitForSelector('.card');
  await sleep(300);
  await shot(page, '03-tracks');
  const cards = await page.$$eval('.card .name', (n) => n.map((x) => x.textContent));
  check('track select lists the built-in circuits', cards.length >= 6, cards.join(', '));

  await page.click('::-p-text(Loop Lagoon)');
  await page.waitForSelector('::-p-text(vs AI)');
  await shot(page, '04-opponent');
  await page.click('::-p-text(vs AI)');
  await page.waitForSelector('.hud', { timeout: 30000 });
  await raceTime(page, -2.2);
  await shot(page, '05-countdown');
  await raceTime(page, 0);
  await page.keyboard.down('ArrowUp');
  await raceTime(page, 2.5);
  await shot(page, '06-racing');
  let s = await state(page);
  check('player accelerates with the arrow key', s && s.speed > 40, `speed ${s?.speed.toFixed(0)} km/h`);
  // ease off for the loop, then keep driving
  for (let k = 0; k < 400; k++) {
    s = await state(page);
    if (s.t > 9) break;
    if (s.speed > 95) await page.keyboard.up('ArrowUp');
    else await page.keyboard.down('ArrowUp');
    await sleep(50);
  }
  await shot(page, '07-loop');
  await page.keyboard.press('KeyC');
  await sleep(600);
  await shot(page, '08-bumper-cam');
  await page.keyboard.press('KeyC');
  await sleep(600);
  await shot(page, '09-trackside-cam');
  await page.keyboard.press('KeyC');
  s = await state(page);
  check('race time runs and checkpoints are passed', s.t > 5 && s.cp > 2, `t=${s.t.toFixed(1)} cp=${s.cp} crashes=${s.crashes} ai cp=${s.ai}`);
  await page.keyboard.up('ArrowUp');
  const before = (await state(page)).crashes;
  await page.keyboard.press('KeyR');
  await sleep(300);
  s = await state(page);
  check('R puts the car back on the track', s.crashes === before + 1, `resets ${before} -> ${s.crashes}`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('::-p-text(Resume)');
  await shot(page, '10-pause');
  await page.click('::-p-text(Resume)');
  await sleep(300);
  await page.keyboard.press('Escape');
  await page.click('::-p-text(Quit to menu)');
  await page.waitForSelector('::-p-text(Track editor)');

  // ---------------------------------------------------------- editor
  await page.click('::-p-text(Track editor)');
  await page.waitForFunction(() => window.__editor, { timeout: 10000 });
  await sleep(400);
  await shot(page, '11-editor-new');
  const plan = [
    ['straight', 14, 14, 0],
    ['curve', 14, 13, 0],
    ['straight', 15, 13, 1],
    ['loop', 16, 13, 1],
    ['straight', 17, 13, 1],
    ['curve', 18, 13, 1],
    ['straight', 18, 14, 0],
    ['straight', 18, 15, 0],
    ['straight', 18, 16, 0],
    ['curve', 18, 17, 2],
    ['straight', 17, 17, 1],
    ['straight', 16, 17, 1],
    ['straight', 15, 17, 1],
    ['curve', 14, 17, 3],
    ['straight', 14, 16, 0],
  ];
  for (const [id, i, j, r] of plan) {
    await page.evaluate((id, r) => window.__editor.select(id, r), id, r);
    const c = await page.evaluate((i, j) => window.__editor.cellCenter(i, j), i, j);
    await page.mouse.click(c.x, c.y);
    await sleep(60);
  }
  await sleep(300);
  await shot(page, '12-editor-built');
  const pieces = await page.evaluate(() => window.__editor.track.pieces.length);
  const valid = await page.evaluate(async () => {
    const { validate } = await import('/src/track/route.ts');
    return validate(window.__editor.track).ok;
  });
  check('editor: tapping cells places pieces', pieces === plan.length + 1, `${pieces} pieces`);
  check('editor: the built circuit validates', valid);
  await page.click('::-p-text(Test drive)');
  await page.waitForSelector('.hud', { timeout: 30000 });
  await raceTime(page, 0);
  await page.keyboard.down('ArrowUp');
  await raceTime(page, 2.5);
  await shot(page, '13-testdrive');
  s = await state(page);
  check('editor: test drive starts a race on the new circuit', s && s.speed > 20, `speed ${s?.speed.toFixed(0)}`);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('Escape');
  await page.click('::-p-text(Back to editor)');
  await page.waitForFunction(() => window.__editor, { timeout: 10000 });
  const saved = await page.evaluate(async () => {
    const db = await import('/src/storage/db.ts');
    return (await db.listUserTracks()).length;
  });
  check('editor: circuit was saved on the device', saved >= 1, `${saved} saved`);
  check('no errors in the console (laptop)', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ------------------------------------------------------------ phone (landscape, touch)
{
  const page = await newPage({ width: 800, height: 380, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await shot(page, '20-phone-menu');
  await page.tap('::-p-text(Play)');
  await page.waitForSelector('.card');
  await sleep(300);
  await shot(page, '21-phone-tracks');
  await page.tap('::-p-text(Meadow Ring)');
  await page.waitForSelector('::-p-text(Solo)');
  await page.tap('::-p-text(Solo)');
  await page.waitForSelector('.tbtn.gas', { timeout: 30000 });
  await raceTime(page, 0);
  const gas = await page.$eval('.tbtn.gas', (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.touchscreen.touchStart(gas.x, gas.y);
  await raceTime(page, 3);
  await shot(page, '22-phone-race');
  const s = await state(page);
  await page.touchscreen.touchEnd();
  check('phone: on-screen gas button drives the car', s && s.speed > 30, `speed ${s?.speed.toFixed(0)}`);
  check('no errors in the console (phone)', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

// ------------------------------------------------------------ full race: finish, results, ghost
{
  const page = await newPage({ width: 960, height: 540 });
  await page.evaluate(() => localStorage.setItem('stuntbaan.settings', JSON.stringify({ quality: 'low', sound: false })));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__app, { timeout: 60000 });
  // a short one-lap circuit with a jump
  const start = async (ghost) =>
    page.evaluate(async (ghost) => {
      const { TrackTurtle } = await import('/src/track/turtle.ts');
      const t = new TrackTurtle(10, 16, 0);
      // two straights of run-up before the jump, as the editor recommends
      t.add('start').s(2).R().s(2).jump('gapw').s(1).R().close();
      const track = t.toTrack({ id: 'e2e-short', name: 'E2E short', laps: 1 });
      const inp = window.__app.input;
      if (!inp.__origRead) inp.__origRead = inp.read.bind(inp);
      inp.read = inp.__origRead;
      await window.__app.startRace({ track, ai: null, ghost });
      if (!window.__app.session) return 'no session';
      // let the AI drive the player's car (stands in for a human)
      const { AIDriver } = await import('/src/game/ai.ts');
      const s = window.__app.session;
      const pl = s.race.player;
      const ai = new AIDriver(s.race.route, 'sam', pl.vehicle.cfg.grip);
      ai.resetTo(pl.sampleIdx);
      let wasCrashed = false;
      window.__app.input.read = (dt) => {
        // like a player: press R when lost, pick the line up again after a reset
        if (pl.crashed) wasCrashed = true;
        else if (wasCrashed) {
          wasCrashed = false;
          ai.resetTo(pl.sampleIdx);
        }
        if (ai.wantsReset && !pl.crashed) s.race.requestReset(pl);
        return ai.drive(pl.vehicle, dt);
      };
    }, ghost);
  await start(false);
  await page.waitForFunction(() => document.body.innerText.includes('Finished!'), { timeout: 600000, polling: 500 });
  await shot(page, '40-results');
  check('race can be finished and shows the results screen', true);
  await page.click('::-p-text(Yes)');
  await page.waitForSelector('::-p-text(Ghost saved)');
  check('ghost can be saved after the race', true);
  const r2 = await start(true);
  if (r2) console.log('start failed:', r2, page.errors);
  await page.waitForFunction(() => window.__app.session && window.__app.session.race.time > 4, { timeout: 120000, polling: 100 });
  await shot(page, '41-vs-ghost');
  const hasGhost = await page.evaluate(() => !!document.querySelector('.hud') && [...document.querySelectorAll('.chip small')].some((e) => e.textContent === 'Ghost'));
  check('racing against the saved ghost', hasGhost);
  const best = await page.evaluate(async () => (await (await import('/src/storage/db.ts')).getBest('e2e-short'))?.time);
  check('best time is stored', best > 0, `best ${best?.toFixed(2)} s`);
  check('no errors in the console (full race)', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`
${results.length - failed}/${results.length} checks passed. Screenshots in ${OUT}/`);
process.exit(failed ? 1 : 0);
