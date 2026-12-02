import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await b.newContext({ viewport: { width: 1100, height: 1400 } });
const p = await ctx.newPage();
const failed = [];
p.on('requestfailed', r => failed.push(r.url().slice(0, 70)));
await p.goto('file:///Users/elgintawiah/Documents/antibiotic/scripts/field-guide-print.html', { waitUntil: 'networkidle' });
await p.evaluate(() => document.fonts.ready);
const have = await p.evaluate(() => ({
  archivo: document.fonts.check('700 16px Archivo'),
  inter: document.fonts.check('400 16px Inter'),
  mono: document.fonts.check('600 16px "JetBrains Mono"'),
  loaded: document.fonts.size,
}));
console.log('fonts available:', JSON.stringify(have));
if (failed.length) console.log('failed requests:', failed.slice(0, 4));
await p.screenshot({ path: '/Users/elgintawiah/Documents/antibiotic/video/guide-check.png', clip: { x: 0, y: 0, width: 1100, height: 760 } });
await p.emulateMedia({ media: 'print' });
await p.waitForTimeout(600);
await p.pdf({
  path: '/Users/elgintawiah/Documents/antibiotic/Resistome-Drift-Field-Guide.pdf',
  format: 'A4', printBackground: true,
  margin: { top: '13mm', bottom: '13mm', left: '12mm', right: '12mm' },
});
await b.close();
console.log('pdf written');
