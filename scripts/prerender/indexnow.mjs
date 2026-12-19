// MUT-2264 (epic MUT-2248): IndexNow, the ping that tells Bing which URLs changed. Pure helpers, so `node --test`
// loads them; `scripts/indexnow.mjs` is the operator command that reads the build and sends the ping.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const KEY_FILE = /^([0-9a-f]{32})\.txt$/;
const MAX_URLS = 10000;

/** The IndexNow key: the one `public/<32 hex>.txt` whose content is its own name. Throws on none, two, or a mismatch. */
export function readKey(publicDir) {
  const files = readdirSync(publicDir).filter((name) => KEY_FILE.test(name));
  if (files.length !== 1) throw new Error(`indexnow: expected one key file in ${publicDir}, found ${files.length}`);
  const key = files[0].replace(/\.txt$/, '');
  if (readFileSync(join(publicDir, files[0]), 'utf8').trim() !== key) throw new Error('indexnow: the key file must contain its own name');
  return key;
}

/** Every `<loc>` of a sitemap, once. */
export function sitemapUrls(xml) {
  return [...new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].replace(/&amp;/g, '&')))];
}

/** The request body: only URLs on the site's own host, at most 10,000. */
export function indexNowPayload({ host, key, urls }) {
  const own = urls.filter((url) => new URL(url).host === host);
  if (own.length === 0) throw new Error('indexnow: no URL on the site host');
  if (own.length > MAX_URLS) throw new Error(`indexnow: ${own.length} URLs, the limit is ${MAX_URLS}`);
  return { host, key, keyLocation: `https://${host}/${key}.txt`, urlList: own };
}
