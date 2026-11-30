// Play-test: drives every circuit through the real menus with the KEYBOARD
// (a bot pressing arrow keys like a person), against an AI opponent.
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
const URL = process.argv[2] ?? 'http://localhost:5173/';
const only = process.argv[3];
mkdirSync('scratch/play', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  protocolTimeout: 1800000,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--autoplay-policy=no-user-gesture-required'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, { timeout: 60000 });
const click = (sel, text) => page.evaluate((sel, text) => {
  const el = [...document.querySelectorAll(sel)].find((e) => !text || e.textContent.includes(text));
  if (!el) return false;
  el.scrollIntoView({ block: 'center' });
  el.click();
  return true;
}, sel, text);

const plan = [
  ['Meadow Ring', 0, 0], ['Hilltop Run', 1, 1], ['Figure Eight', 2, 2], ['Splash Canyon', 3, 3], ['Dust Devil', 8, 4],
  ['Loop Lagoon', 5, 5], ['Frozen Pass', 8, 6], ['Twister', 6, 7], ['Grand Stunt Tour', 9, 2],
];
const results = [];
for (const [name, carSteps, oppSteps] of plan) {
  if (only && !name.toLowerCase().includes(only)) continue;
  // through the menus: Play -> circuit -> choose car and opponent in the carousels -> vs AI
  await page.evaluate(() => window.__app.leaveRace?.());
  await sleep(300);
  if (!(await click('button', 'Play'))) await click('button', 'Back');
  await page.waitForSelector('.card', { timeout: 20000 });
  await click('.card', name);
  await page.waitForSelector('.carousel', { timeout: 20000 });
  // start from the first car and opponent, then step
  const resetCarousels = async () => {
    for (let k = 0; k < 12; k++) {
      const cur = await page.$$eval('.carousel .carousel-pos', (e) => e.map((x) => x.textContent));
      if (cur[0].startsWith('1 /') && cur[1].startsWith('1 /')) break;
      if (!cur[0].startsWith('1 /')) await page.click('[aria-label="Next car"]');
      if (!cur[1].startsWith('1 /')) await page.click('[aria-label="Next opponent"]');
    }
  };
  await resetCarousels();
  for (let k = 0; k < carSteps; k++) await page.click('[aria-label="Next car"]');
  for (let k = 0; k < oppSteps; k++) await page.click('[aria-label="Next opponent"]');
  const picked = await page.$$eval('.carousel .carousel-name', (e) => e.map((x) => x.textContent.trim()));
  await click('button', 'vs AI');
  await page.waitForFunction(() => window.__app.session && window.__app.session.race, { timeout: 60000 });

  // the keyboard bot
  await page.evaluate(async () => {
    const { AIDriver } = await import('/src/game/ai.ts');
    const s = window.__app.session, race = s.race, pl = race.player;
    const brain = new AIDriver(race.route, 'sam', pl.vehicle.cfg.grip, 3, pl.vehicle.cfg.looseGrip ?? 1);
    brain.resetTo(pl.sampleIdx);
    const held = new Set();
    const key = (code, down) => {
      if (down === held.has(code)) return;
      down ? held.add(code) : held.delete(code);
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
    };
    const st = (window.__bot = { resets: 0, frames: [], last: performance.now(), done: false, crashed: false });
    const loop = () => {
      if (!window.__app.session || window.__app.session !== s) { for (const c of [...held]) key(c, false); st.done = true; return; }
      const now = performance.now();
      st.frames.push(now - st.last);
      st.last = now;
      if (pl.crashed) st.crashed = true;
      else if (st.crashed) { st.crashed = false; brain.resetTo(pl.sampleIdx); }
      if (race.state === 'running' && !pl.crashed && !pl.finished) {
        const others = race.opponent ? [{ pos: race.opponent.vehicle.position, vel: race.opponent.vehicle.velocity }] : [];
        const c = brain.drive(pl.vehicle, 1 / 60, others);
        key('ArrowUp', c.throttle > 0.3);
        key('ArrowDown', c.brake > 0.2 && c.throttle <= 0.3);
        // tap the arrow keys like a person: held for a share of the time that matches the steering wanted
        st.acc = (st.acc ?? 0) + Math.min(1, Math.abs(c.steer) * 1.3);
        const tap = st.acc >= 1;
        if (tap) st.acc -= 1;
        key('ArrowRight', tap && c.steer > 0.04);
        key('ArrowLeft', tap && c.steer < -0.04);
        if (brain.wantsReset) {
          key('KeyR', true);
          setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR', bubbles: true })), 50);
          held.delete('KeyR');
          st.resets++;
          brain.resetTo(pl.sampleIdx);
        }
      } else for (const c of [...held]) key(c, false);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  // wait for the results screen (or give up after 6 minutes)
  const t0 = Date.now();
  let finished = false;
  while (Date.now() - t0 < 360000) {
    await sleep(2000);
    if (await page.evaluate(() => document.body.innerText.includes('Finished!'))) {
      finished = true;
      break;
    }
  }
  await page.screenshot({ path: `scratch/play/${name.replace(/\W+/g, '_')}.png` });
  const info = await page.evaluate(() => {
    const s = window.__app.session;
    const b = window.__bot;
    const f = b.frames.slice(60).sort((x, y) => x - y);
    const p = s.race.player, o = s.race.opponent;
    return {
      time: p.finishTime.toFixed(1), crashes: p.crashes, resets: b.resets,
      opp: o ? `${o.finished ? o.finishTime.toFixed(1) : 'DNF'} (crashes ${o.crashes})` : '-',
      fpsMedian: f.length ? (1000 / f[Math.floor(f.length / 2)]).toFixed(0) : '?', p95ms: f.length ? f[Math.floor(f.length * 0.95)].toFixed(1) : '?',
      verdict: [...document.querySelectorAll('.panel p')].map((x) => x.textContent).find((x) => /beat|won/i.test(x)) ?? '',
    };
  });
  const row = { name, car: picked[0], opponent: picked[1], finished, ...info };
  results.push(row);
  console.log(JSON.stringify(row));
  // keep one ghost on the first circuit, decline the rest
  await click('button', results.length === 1 ? 'Yes' : 'No');
  await sleep(500);
  await click('button', 'Menu');
  await sleep(500);
}
console.log('errors', errors.slice(0, 10));
await browser.close();
