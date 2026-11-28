// Checks that the built game (npm run build && npm run preview) works with no
// network at all, like a phone in airplane mode.
//   node scripts/offline-test.mjs [url]
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const URL = process.argv[2] ?? 'http://localhost:4173/';
const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 420, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
let ok = true;
const check = (name, cond, info = '') => {
  ok = ok && cond;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
};
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, { timeout: 60000 });
const manifest = await page.evaluate(async () => {
  const href = document.querySelector('link[rel=manifest]')?.getAttribute('href');
  return href ? (await fetch(href)).json() : null;
});
check('web app manifest is linked', !!manifest, manifest ? `${manifest.name}, display=${manifest.display}, orientation=${manifest.orientation}, icons=${manifest.icons.length}` : '');
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload({ waitUntil: 'load' });
const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
check('service worker controls the page', controlled);
const cached = await page.evaluate(async () => {
  const keys = await caches.keys();
  let n = 0;
  for (const k of keys) n += (await (await caches.open(k)).keys()).length;
  return n;
});
check('game files are cached for offline use', cached >= 8, `${cached} files cached`);

// ---- airplane mode
await page.setOfflineMode(true);
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => window.__app, { timeout: 60000 });
check('game starts with no network', true);
await page.tap('::-p-text(Play)');
await page.waitForSelector('.card');
await page.tap('::-p-text(Twister)');
await page.waitForSelector('::-p-text(vs AI)');
await page.tap('::-p-text(vs AI)');
await page.waitForFunction(() => window.__app.session && window.__app.session.race.time > 1, { timeout: 90000 });
const t = await page.evaluate(() => window.__app.session.race.time);
check('a race runs offline (vs AI)', t > 1, `race time ${t.toFixed(1)} s`);
await page.screenshot({ path: 'scratch/shots/30-offline-race.png' });
check('no page errors offline', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(ok ? 0 : 1);
