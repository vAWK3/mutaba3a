// MUT-104: the site's share card, public/og-card-ar-1200x630.png. Built from what the landing already ships: the mark
// (public/favicon.svg), the Arabic hero headline and the public host. Run: node scripts/make-site-card.mjs
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = (path) => readFileSync(join(root, path));
const { hero } = JSON.parse(file('src/lib/i18n/translations/ar/landing.json')).landing;
const { domain } = JSON.parse(file('config/hosts.json')).production;
// The mark without the tab icon's tile and dark-scheme colours: the card is always light.
const mark = String(file('public/favicon.svg')).match(/<path[\s\S]*<circle[^>]*\/>/)[0];
const font = (weight, name) => `@font-face{font-family:card;font-weight:${weight};src:url(data:font/otf;base64,${file(`src/assets/fonts/${name}`).toString('base64')})}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
await page.setContent(`<html dir="rtl" lang="ar"><head><style>
${font(400, 'thmanyah-serif-display-regular.otf')}${font(700, 'thmanyah-serif-display-bold.otf')}
body{margin:0;width:1200px;height:630px;position:relative;background:#FDF6EC;color:#3A2D4A;font-family:card}
svg{position:absolute;right:95px;top:202px;width:226px;height:226px}
.text{position:absolute;right:400px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;white-space:nowrap}
.name{font-size:56px;font-weight:700;margin-bottom:6px}
.line{font-size:86px;font-weight:700;line-height:1.5}
.host{position:absolute;left:90px;bottom:56px;font:500 26px ui-monospace,Menlo,monospace;color:#57496B;direction:ltr}
.a{fill:#BCABF1}.b{fill:#F499A7}.c{fill:#F5AB77}.d{fill:#795DBA}
</style></head><body><svg viewBox="2 2 96 96">${mark}</svg><div class="text"><div class="name">متابعة</div><div class="line">${hero.headlineLine1}</div><div class="line">${hero.headlineLine2}</div></div><div class="host">${domain}</div></body></html>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(root, 'public/og-card-ar-1200x630.png') });
await browser.close();
