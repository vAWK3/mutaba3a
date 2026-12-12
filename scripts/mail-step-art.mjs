// MUT-1852: renders the record-income-and-expenses guide's four step drawings (assets/illustrations/source/guide-record-N[-rtl].svg)
// to the mail's static art (src/hosted/public/mail/v2/step-record-N[-rtl]-2x.png): 320 px square, transparent. Run: node scripts/mail-step-art.mjs
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const out = 'src/hosted/public/mail/v2';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 160, height: 160 }, deviceScaleFactor: 2 });
for (const n of [1, 2, 3, 4]) {
  for (const rtl of [false, true]) {
    const svg = readFileSync(`assets/illustrations/source/guide-record-${n}${rtl ? '-rtl' : ''}.svg`, 'utf8');
    await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
    await page.screenshot({ path: `${out}/step-record-${n}${rtl ? '-rtl' : ''}-2x.png`, omitBackground: true, clip: { x: 0, y: 0, width: 160, height: 160 } });
  }
}
await browser.close();
