import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await (await b.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
p.on('pageerror', e => console.log('PAGE ERROR:', e.message));
p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE ERROR:', m.text()); });
await p.goto('http://127.0.0.1:8779/', { waitUntil: 'load' });
for (const s of [2, 12, 24, 30]) {
  await p.waitForTimeout(s === 2 ? 2000 : (s - (s === 12 ? 2 : s === 24 ? 12 : 24)) * 1000);
  const buttons = await p.locator('button').allTextContents();
  const h1 = await p.locator('h1').allTextContents();
  const h2 = await p.locator('h2').allTextContents();
  console.log(s + 's  buttons=' + JSON.stringify(buttons) + '  h1=' + JSON.stringify(h1) + '  h2=' + JSON.stringify(h2));
}
await p.screenshot({ path: '/Users/elgintawiah/Documents/antibiotic/video/probe.png' });
console.log('api present:', await p.evaluate(() => !!window.__resistome));
await b.close();
