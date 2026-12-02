/**
 * Records a five minute gameplay video of Resistome Drift.
 *
 * Drives the real game in Chrome with real key and mouse events, paced to the
 * recording script: cold open, chart tour, escape the courier, the sewage
 * overflow, gene costs, drift offshore, the descent, the archive. Silent.
 */
import { chromium } from 'playwright-core';

const URL = process.env.GAME_URL || 'http://127.0.0.1:8779/';
const OUT = process.env.OUT_DIR || '/Users/elgintawiah/Documents/antibiotic/video';
const W = 1600, H = 900;

const log = (t, m) => console.log('  ' + String(t).padStart(5) + 's  ' + m);
let t0 = Date.now();
const el = () => ((Date.now() - t0) / 1000).toFixed(0);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
  recordVideo: { dir: OUT, size: { width: W, height: H } },
  reducedMotion: 'no-preference',
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('  PAGE ERROR: ' + e.message));

await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__resistome, null, { timeout: 20000 });
const api = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const dbg = () => api(() => window.__resistome.debug());

const KEY = { w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', q: 'KeyQ', f: 'KeyF', g: 'KeyG', x: 'KeyX', m: 'KeyM' };
const held = new Set();
async function hold(k) { if (!held.has(k)) { await page.keyboard.down(KEY[k] || k); held.add(k); } }
async function release(k) { if (held.has(k)) { await page.keyboard.up(KEY[k] || k); held.delete(k); } }
async function clearDirs() { for (const k of ['w', 'a', 's', 'd']) await release(k); }
async function tap(k) { await page.keyboard.press(KEY[k] || k); }
async function setTime(n) { await api((v) => window.__resistome.setTime(v), n); }

/** Point the cell at a local offset, like a player steering toward something. */
async function aim(v) {
  await clearDirs();
  if (!v) return;
  if (Math.abs(v.x) > 1.5e-6) await hold(v.x > 0 ? 'd' : 'a');
  if (Math.abs(v.y) > 1.5e-6) await hold(v.y > 0 ? 's' : 'w');
}

console.log('RECORDING\n');

/* ---- 0:00 cold open, five beats, plays itself ---- */
log(el(), 'cold open');
await wait(23500);

/* ---- 0:23 briefing, then begin ---- */
log(el(), 'briefing');
await wait(5000);
await page.getByRole('button', { name: /begin drifting/i }).click();
await wait(2500);

/* ---- 0:31 the chart ---- */
log(el(), 'chart tour');
await tap('m');
await wait(2500);
for (const [x, y, hangMs] of [[430, 150, 5200], [700, 300, 5500], [1180, 790, 5200], [980, 300, 3600]]) {
  await page.mouse.move(x, y, { steps: 24 });
  await wait(hangMs);
}
await page.mouse.move(W / 2, H / 2, { steps: 12 });
await wait(1200);
await tap('m');
await wait(2000);

/* ---- 1:05 escape the courier ---- */
log(el(), 'escape the courier');
await hold('q');
let guard = Date.now();
for (;;) {
  const d = await dbg();
  if (d.host !== 'ent') break;
  if (Date.now() - guard > 50000) break;
  await aim(d.nearest);
  await wait(450);
}
await clearDirs();
await release('q');
log(el(), 'transferred, holding on the new host');
await wait(6000);

/* ---- 1:45 the overflow ---- */
log(el(), 'waiting for the storm overflow');
await setTime(10);
guard = Date.now();
for (;;) {
  const on = await api(() => window.__resistome.debug().cso ?? null);
  if (on === true) break;
  if (Date.now() - guard > 40000) break;
  await wait(400);
}
await setTime(1);
log(el(), 'overflow is on, taking genes from the couriers');
await wait(3000);
await hold('q');
guard = Date.now();
while (Date.now() - guard < 26000) {
  const n = (await dbg()).nearest;
  await aim(n);
  await wait(650);
}
await clearDirs();
await release('q');
await wait(3500);

/* ---- 2:25 what a gene costs ---- */
log(el(), 'gene tooltips and burden');
for (const name of ['tetA']) {
  const em = page.locator(`em:text-is("${name}")`).first();
  if (await em.count()) { await em.hover(); await wait(6500); }
}
const rows = page.locator('em').filter({ hasText: /^(sul1|blaTEM-1|qacEΔ1|intI1|merA|acrAB-tolC)$/ });
if (await rows.count()) {
  await rows.first().hover();
  await wait(6500);
  const x = page.locator('button', { hasText: /^×$/ }).first();
  if (await x.count()) { await x.click(); await wait(3500); }
} else {
  await wait(10000);
}
await page.mouse.move(W / 2, H - 120, { steps: 10 });
await wait(2000);

/* ---- 2:55 offshore ---- */
log(el(), 'swimming clear of the plume');
await setTime(10);
await hold('d');
guard = Date.now();
for (;;) {
  const r = await api(() => {
    const d = window.__resistome.debug();
    return d.ratio !== undefined ? d.ratio : 0;
  });
  if (r < 0.3) break;
  if (Date.now() - guard > 25000) break;
  await wait(500);
}
await clearDirs();
log(el(), 'riding the current offshore');
await setTime(6000);
guard = Date.now();
for (;;) {
  const d = await dbg();
  if (d.wx >= 11000) break;
  if (d.tscale < 300) await setTime(6000);
  if (Date.now() - guard > 95000) break;
  await wait(700);
}
await setTime(1);
log(el(), 'at ' + (((await dbg()).wx) / 1000).toFixed(1) + ' km');
await wait(2500);

/* ---- 3:25 the descent ---- */
log(el(), 'finding a fast pellet');
guard = Date.now();
for (;;) {
  const d = await dbg();
  if (d.att) {
    const mpd = await api(() => (window.__resistome.debug().sink ?? 0));
    if (mpd >= 600) break;
    await tap('Space');              // too slow, let go and keep looking
    await wait(250);
    continue;
  }
  const a = d.nearAgg;
  if (a) {
    await aim(a);
    if (a.d < 1.6e-5) await tap('Space');
  } else {
    await aim({ x: (Math.random() - 0.5) * 2e-4, y: (Math.random() - 0.5) * 2e-4 });
  }
  await wait(400);
  if (Date.now() - guard > 80000) break;
}
await clearDirs();
const sinking = await api(() => {
  const a = window.__resistome.debug();
  return a.att ? 'attached' : 'not attached';
});
log(el(), sinking);
await wait(3000);
await tap('f');                 // pumps off, no drug down here
await wait(3000);
await setTime(6000);
guard = Date.now();
let lastReport = 0;
for (;;) {
  const d = await dbg();
  if (d.floor && d.wy > d.floor - 4) break;   // ride it all the way to the seabed
  if (d.tscale < 300) await setTime(6000);
  if (d.wy - lastReport > 400) { lastReport = d.wy; log(el(), Math.round(d.wy) + ' m'); }
  if (!d.att) {
    const a = d.nearAgg;
    if (a && a.dense) { await aim(a); if (a.d < 1.2e-5) await tap('Space'); }
  }
  if (Date.now() - guard > 300000) break;
  await wait(900);
}
await clearDirs();
await setTime(1);
await wait(4000);

/* ---- 4:20 archive ---- */
log(el(), 'integrating');
for (let i = 0; i < 6; i++) { await tap('g'); await wait(600); }
await wait(4000);
let won = 0;
for (let i = 0; i < 10 && !won; i++) {
  won = await page.locator('h2', { hasText: 'ARCHIVED' }).count();
  if (!won) { await tap('g'); await wait(900); }
}
const fin = await dbg();
log(el(), won ? 'ARCHIVED on screen' : 'no win: depth ' + Math.round(fin.wy) + ' of floor ' + Math.round(fin.floor));
await page.mouse.wheel(0, 320);
await wait(9000);
await page.mouse.wheel(0, 320);
await wait(9000);

log(el(), 'done, finalising video');
await ctx.close();
await browser.close();
console.log('\n  video written to ' + OUT);
