// MUT-2020: the two calculators' share cards. The Claude Design artwork (svg, with -rtl variants) is the background and
// the tool's name is set as text on its free side, in each language. Writes public/og/<tool>-<lang>.png (1200x630).
// Run: node scripts/make-og-cards.mjs <folder with og-vat.svg, og-vat-rtl.svg, og-due-date.svg, og-due-date-rtl.svg>
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const source = process.argv[2];
if (!source) throw new Error('Pass the folder with the og-*.svg files');
const out = join(dirname(fileURLToPath(import.meta.url)), '../public/og');
mkdirSync(out, { recursive: true });

// Keep in step with SITE_COPY[lang].tools.{vat,due}.title (src/pages/landing/site/siteCopy.ts).
const TITLES = {
  vat: { ar: 'حاسبة ضريبة القيمة المضافة', en: 'VAT calculator', he: 'מחשבון מע״מ' },
  'due-date': { ar: 'حاسبة موعد الدفع', en: 'Payment due-date calculator', he: 'מחשבון מועד תשלום' },
};
const RTL = new Set(['ar', 'he']);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [tool, titles] of Object.entries(TITLES)) {
  for (const [lang, title] of Object.entries(titles)) {
    const rtl = RTL.has(lang);
    const svg = readFileSync(join(source, `og-${tool}${rtl ? '-rtl' : ''}.svg`));
    const side = rtl ? 'right' : 'left';
    await page.setContent(
      `<html dir="${rtl ? 'rtl' : 'ltr'}" lang="${lang}"><body style="margin:0;width:1200px;height:630px;position:relative;background:url('data:image/svg+xml;base64,${svg.toString('base64')}') no-repeat;background-size:1200px 630px">` +
        `<div style="position:absolute;${side}:72px;top:0;bottom:0;width:480px;display:flex;align-items:center;font:700 64px/1.25 system-ui,'Helvetica Neue',Arial,sans-serif;color:#3B2A6B;text-align:${side}">${title}</div></body></html>`,
    );
    await page.screenshot({ path: join(out, `${tool}-${lang}.png`), clip: { x: 0, y: 0, width: 1200, height: 630 } });
  }
}
await browser.close();
