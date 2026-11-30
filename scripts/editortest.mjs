// Editor test through the real UI: build a circuit by clicking, paint surfaces,
// pick a landscape, undo/redo, save, test-drive it with the keyboard bot.
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
const URL = process.argv[2] ?? 'http://localhost:5173/';
mkdirSync('scratch/edit', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  protocolTimeout: 1800000,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => d.accept());
const checks = [];
const check = (name, ok, info = '') => {
  checks.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
};
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, { timeout: 60000 });
const clickText = (sel, text) => page.evaluate((sel, text) => {
  const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text));
  if (!el) return false;
  el.click();
  return true;
}, sel, text);
const clickTitle = (title) => page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => (b.title || '').startsWith(t))?.click(), title);
const tapCell = async (i, j) => {
  const p = await page.evaluate((i, j) => window.__editor.cellCenter(i, j), i, j);
  await page.mouse.click(p.x, p.y);
  await sleep(60);
};

await clickText('button', 'Track editor');
await page.waitForFunction(() => window.__editor, { timeout: 20000 });
await sleep(500);

// the circuit, worked out with the same "driving directions" helper the built-in tracks use
const plan = await page.evaluate(async () => {
  const { TrackTurtle } = await import('/src/track/turtle.ts');
  const t = new TrackTurtle(14, 15, 0);
  t.add('start').s(1).add('chicane').s(1).add('bank', { turn: 'R' }).s(1).add('tunnel').add('halfpipe').s(1).R().s(1).R();
  t.s(1).up(true).add('elevated').add('elevated').add('elevated').add('elevated').down(true).s(2).jump('gapw').s(1).close();
  return t.pieces;
});
console.log('pieces to place:', plan.length);
let rot = 0;
const names = await page.evaluate(async () => {
  const { PIECES } = await import('/src/track/pieces.ts');
  return Object.fromEntries(Object.values(PIECES).map((p) => [p.id, p.name]));
});
for (const [id, i, j, r] of plan.slice(1)) {
  await page.evaluate((name) => [...document.querySelectorAll('.ed-pal-item')].find((b) => b.textContent.trim() === name).click(), names[id]);
  while (rot !== r) {
    await clickTitle('Rotate');
    rot = (rot + 1) % 4;
  }
  await tapCell(i, j);
}
const st1 = await page.evaluate(() => ({ n: window.__editor.track.pieces.length, badge: document.querySelector('.ed-badge').textContent }));
check('circuit built by clicking validates', st1.badge.includes('Ready'), `${st1.n} pieces, badge "${st1.badge}"`);
const same = await page.evaluate((plan) => {
  const key = (p) => p.slice(0, 5).join(',');
  const have = new Set(window.__editor.track.pieces.map(key));
  return plan.filter((p) => !have.has(key(p))).map(key);
}, plan);
check('every piece ended up where planned (incl. the bridge over the road)', same.length === 0, same.join(' | '));
await page.screenshot({ path: 'scratch/edit/1-built.png' });

// undo / redo
await clickText('.ed-pal-item', 'Straight');
await tapCell(3, 3);
const nA = await page.evaluate(() => window.__editor.track.pieces.length);
await clickTitle('Undo');
const nB = await page.evaluate(() => window.__editor.track.pieces.length);
await clickTitle('Redo');
const nC = await page.evaluate(() => window.__editor.track.pieces.length);
await clickTitle('Undo');
check('undo and redo', nB === nA - 1 && nC === nA, `${nA} -> ${nB} -> ${nC}`);

// paint: dirt on the tunnel stretch, ice on the two straights before the right turn
await clickTitle('Road surface');
await clickText('.ed-paint button', 'Dirt');
const dirtCells = plan.filter((p) => ['tunnel', 'halfpipe'].includes(p[0])).map((p) => [p[1], p[2]]);
for (const [i, j] of dirtCells) await tapCell(i, j);
await clickText('.ed-paint button', 'Ice');
const iceCells = plan.slice(1).filter((p, k, arr) => p[0] === 'straight' && arr[k + 1]?.[0] === 'curve').map((p) => [p[1], p[2]]).slice(0, 1);
for (const [i, j] of iceCells) await tapCell(i, j);
// a stunt cannot be painted
const loopCell = plan.find((p) => p[0] === 'kicker');
await tapCell(loopCell[1], loopCell[2]);
const surf = await page.evaluate(() => window.__editor.track.pieces.filter((p) => p[5]).map((p) => p[0] + ':' + p[5]));
check('paint tool: dirt and ice on roads, not on the jump', surf.includes('tunnel:1') && surf.includes('halfpipe:1') && surf.some((s) => s.endsWith(':2')) && !surf.some((s) => s.startsWith('kicker')), surf.join(' '));

// raise terrain on an empty cell, then lower it again
await clickTitle('Raise');
await tapCell(4, 25);
const lv = await page.evaluate(async () => (await import('/src/track/types.ts')).terrainLevel(window.__editor.track, 4, 25));
await clickTitle('Lower');
await tapCell(4, 25);
check('raise / lower terrain', lv === 1, `level after raise: ${lv}`);

// landscape + save via the File panel
await clickText('button', 'File');
await sleep(300);
await clickText('.seg button', 'Winter');
await sleep(200);
await page.evaluate(() => [...document.querySelectorAll('.ed-file-actions button')].find((b) => b.textContent === 'Save').click());
await sleep(800);
const saved = await page.evaluate(async () => {
  const db = await import('/src/storage/db.ts');
  const list = await db.listUserTracks();
  const t = list.find((x) => x.id === window.__editor.track.id);
  return t ? { theme: t.theme, n: t.pieces.length } : null;
});
check('saved on the device with the winter landscape', !!saved && saved.theme === 'winter', JSON.stringify(saved));
await page.screenshot({ path: 'scratch/edit/2-painted.png' });

// test drive with the keyboard bot
await clickText('button', 'Test drive');
await page.waitForFunction(() => window.__app.session && window.__app.session.race, { timeout: 60000 });
await page.evaluate(async () => {
  const { AIDriver } = await import('/src/game/ai.ts');
  const s = window.__app.session, race = s.race, pl = race.player;
  const brain = new AIDriver(race.route, 'sam', pl.vehicle.cfg.grip, 3, pl.vehicle.cfg.looseGrip ?? 1);
  brain.resetTo(pl.sampleIdx);
  const held = new Set();
  const key = (code, down) => {
    if (down === held.has(code)) return;
    down ? held.add(code) : held.delete(code);
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
  };
  let wasCrashed = false;
  window.__bot = { resets: 0 };
  const loop = () => {
    if (window.__app.session !== s) { for (const c of [...held]) key(c, false); return; }
    if (pl.crashed) wasCrashed = true;
    else if (wasCrashed) { wasCrashed = false; brain.resetTo(pl.sampleIdx); }
    if (race.state === 'running' && !pl.crashed && !pl.finished) {
      const c = brain.drive(pl.vehicle, 1 / 60);
      key('ArrowUp', c.throttle > 0.3);
      key('ArrowDown', c.brake > 0.2 && c.throttle <= 0.3);
      window.__acc = (window.__acc ?? 0) + Math.min(1, Math.abs(c.steer) * 1.3);
      const tap = window.__acc >= 1;
      if (tap) window.__acc -= 1;
      key('ArrowRight', tap && c.steer > 0.04);
      key('ArrowLeft', tap && c.steer < -0.04);
      if (brain.wantsReset) {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR', bubbles: true }));
        window.__bot.resets++;
        brain.resetTo(pl.sampleIdx);
      }
    } else for (const c of [...held]) key(c, false);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});
await sleep(25000);
await page.screenshot({ path: 'scratch/edit/3-testdrive.png' });
let finished = false;
for (let k = 0; k < 200 && !finished; k++) {
  await sleep(2000);
  finished = await page.evaluate(() => document.body.innerText.includes('Finished!'));
}
const run = await page.evaluate(() => ({ t: window.__app.session?.race.player.finishTime.toFixed(1), crashes: window.__app.session?.race.player.crashes, resets: window.__bot.resets, theme: window.__app.session?.setup.track.theme }));
check('test drive of the new circuit can be finished with the keyboard', finished, JSON.stringify(run));
await clickText('button', 'Back to editor');
await page.waitForFunction(() => window.__editor, { timeout: 20000 });
const back = await page.evaluate(() => window.__editor.track.pieces.length);
check('back in the editor with the same circuit', back === st1.n, `${back} pieces`);
check('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`${checks.filter(Boolean).length}/${checks.length} passed`);
await browser.close();
