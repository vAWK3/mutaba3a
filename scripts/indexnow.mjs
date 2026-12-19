// MUT-2264: tell Bing (IndexNow) which site URLs changed. Operator step after a web deploy, not part of any build
// (docs/operations/before-release.md). `node scripts/indexnow.mjs [--dry] [urls...]`: no URLs = every sitemap URL.
import { readFileSync } from 'node:fs';
import { INDEXNOW_ENDPOINT, indexNowPayload, readKey, sitemapUrls } from './prerender/indexnow.mjs';

const hosts = JSON.parse(readFileSync(new URL('../config/hosts.json', import.meta.url), 'utf8')).production;
const host = hosts.domain;
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const given = args.filter((arg) => arg.startsWith('https://'));
const urls = given.length > 0 ? given : sitemapUrls(readFileSync(new URL('../dist-web/sitemap.xml', import.meta.url), 'utf8'));
const payload = indexNowPayload({ host, key: readKey(new URL('../public/', import.meta.url).pathname), urls });
if (dry) {
  console.log(`indexnow (dry): ${payload.urlList.length} URLs for ${payload.host}, key file ${payload.keyLocation}`);
} else {
  const response = await fetch(INDEXNOW_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(payload) });
  console.log(`indexnow: ${response.status} for ${payload.urlList.length} URLs`);
  if (response.status >= 400) process.exit(1);
}
