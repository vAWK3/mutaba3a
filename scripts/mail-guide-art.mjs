// MUT-2055: renders each weekly-guide mail's picture, the guide's existing hero (assets/illustrations/source/<hero>[-rtl].svg, drawn 120×96),
// to the mail's static art (src/hosted/public/mail/v2/<hero>[-rtl]-2x.png): 320×256, transparent, 8-bit RGBA. No new art.
// Run: node scripts/mail-guide-art.mjs   (then update server/src/weekly-guide/__tests__/guide-art.sha256.json: the test prints the hashes)
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const out = 'src/hosted/public/mail/v2';
const heroes = JSON.parse(readFileSync('server/src/weekly-guide/guide-copy.json', 'utf8')).map((row) => row.hero);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 160, height: 128 }, deviceScaleFactor: 2 });
for (const hero of heroes) {
  for (const rtl of [false, true]) {
    const svg = readFileSync(`assets/illustrations/source/${hero}${rtl ? '-rtl' : ''}.svg`, 'utf8').replace('<svg ', '<svg style="width:160px;height:128px" ');
    await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
    await page.screenshot({ path: `${out}/${hero}${rtl ? '-rtl' : ''}-2x.png`, omitBackground: true, clip: { x: 0, y: 0, width: 160, height: 128 } });
  }
}
await browser.close();
