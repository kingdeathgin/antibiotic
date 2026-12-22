import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await (await b.newContext()).newPage();
await p.goto('file:///Users/elgintawiah/Documents/antibiotic/scripts/manual-print.html', { waitUntil: 'networkidle' });
await p.emulateMedia({ media: 'print' });
await p.evaluate(() => document.fonts.ready);
await p.pdf({ path: '/Users/elgintawiah/Documents/antibiotic/Resistome-Drift-Manual.pdf', format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '16mm', left: '16mm', right: '16mm' } });
await b.close();
