// MUT-1068 spike prototype. Dependency-free (node:crypto, node:dns only). NOT production code:
// MUT-1073 builds the real thing on mailauth + mailparser. This exists to prove the D3 rules on fixtures
// and to measure our side's cost on a 25 MiB message.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';

// ---------- MIME: split head/body, keep header order and raw bytes ----------
export function splitMessage(raw) {
  const s = raw.replace(/\r?\n/g, '\r\n');
  const idx = s.indexOf('\r\n\r\n');
  const head = idx === -1 ? s : s.slice(0, idx + 2);
  const body = idx === -1 ? '' : s.slice(idx + 4);
  const headers = [];
  for (const line of head.split(/(?<=\r\n)/)) {
    if (line === '') continue;
    if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1].raw += line;
    else headers.push({ raw: line });
  }
  for (const h of headers) {
    const c = h.raw.indexOf(':');
    h.name = h.raw.slice(0, c).trim();
    h.key = h.name.toLowerCase();
    h.value = h.raw.slice(c + 1).replace(/\r\n$/, '');
  }
  return { headers, body };
}
export const unfold = (v) => v.replace(/\r\n(?=[ \t])/g, '').trim();
export const firstHeader = (msg, key) => msg.headers.find((h) => h.key === key);
export const allHeaders = (msg, key) => msg.headers.filter((h) => h.key === key);

export function parseTags(value) {
  const out = {};
  for (const part of unfold(value).split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// ---------- canonicalization (RFC 6376 §3.4) ----------
function canonHeaderRelaxed(h) {
  const v = h.value.replace(/\r\n/g, '').replace(/[ \t]+/g, ' ').trim();
  return `${h.key}:${v}\r\n`;
}
const canonHeader = (h, alg) => (alg === 'relaxed' ? canonHeaderRelaxed(h) : h.raw);
export function canonBody(body, alg) {
  let b = body;
  if (alg === 'relaxed') {
    b = b.split('\r\n').map((l) => l.replace(/[ \t]+/g, ' ').replace(/ $/, '')).join('\r\n');
    b = b.replace(/(\r\n)*$/, '');
    return b === '' ? '' : b + '\r\n';
  }
  b = b.replace(/(\r\n)*$/, '');
  return b + '\r\n';
}
// Select headers listed in h=, bottom-up, each instance once (RFC 6376 §5.4.2).
function selectHeaders(msg, hList, exclude) {
  const used = new Set();
  const out = [];
  for (const name of hList) {
    const key = name.trim().toLowerCase();
    for (let i = msg.headers.length - 1; i >= 0; i--) {
      const h = msg.headers[i];
      if (h.key === key && !used.has(i) && h !== exclude) { used.add(i); out.push(h); break; }
    }
  }
  return out;
}
// The b= value (and its surrounding whitespace) is treated as empty; bh= is untouched (`b\s*=` needs = right after b).
const B_TAG = /((?:^|[;:])\s*b\s*=)[^;]*/;
const stripB = (h) => ({ ...h, value: h.value.replace(B_TAG, '$1'), raw: h.raw.replace(B_TAG, '$1') });

// ---------- keys ----------
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
export function makeResolver(stub) {
  // stub: { 'sel._domainkey.d': 'v=DKIM1; k=rsa; p=...' , '_dmarc.d': 'v=DMARC1; p=reject' }
  return async (name) => {
    if (stub) { if (!(name in stub)) { const e = new Error('ENOTFOUND'); e.code = 'ENOTFOUND'; throw e; } return [[stub[name]]]; }
    return dns.resolveTxt(name);
  };
}
async function getKey(resolveTxt, selector, domain) {
  const recs = await resolveTxt(`${selector}._domainkey.${domain}`);
  const tags = parseTags(recs[0].join(''));
  if (!tags.p) return null;
  const der = Buffer.from(tags.p.replace(/\s+/g, ''), 'base64');
  if ((tags.k || 'rsa') === 'ed25519') return { k: 'ed25519', key: crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, der]), format: 'der', type: 'spki' }) };
  return { k: 'rsa', key: crypto.createPublicKey({ key: der, format: 'der', type: 'spki' }) };
}
function verifySig(a, keyObj, data, sigB64) {
  const sig = Buffer.from(sigB64.replace(/\s+/g, ''), 'base64');
  if (a === 'ed25519-sha256') {
    // RFC 8463: ed25519 signs the SHA-256 hash of the canonical data.
    return crypto.verify(null, crypto.createHash('sha256').update(data).digest(), keyObj.key, sig);
  }
  if (a === 'rsa-sha256') {
    if (keyObj.key.asymmetricKeyDetails?.modulusLength < 1024) return false;
    return crypto.verify('sha256', Buffer.from(data, 'binary'), keyObj.key, sig);
  }
  return false; // rsa-sha1 and others refused
}

// ---------- DKIM (RFC 6376) and ARC-Message-Signature (same algorithm) ----------
export async function verifyDkimHeader(msg, sigHeader, resolveTxt) {
  const t = parseTags(sigHeader.value);
  const [hc, bc = 'simple'] = (t.c || 'simple/simple').split('/');
  if (t.l) return { result: 'neutral', d: t.d, reason: 'l= refused (body can be appended)' };
  const bh = crypto.createHash('sha256').update(canonBody(msg.body, bc), 'binary').digest('base64');
  if (bh !== (t.bh || '').replace(/\s+/g, '')) return { result: 'fail', d: t.d, reason: 'body hash' };
  const hList = (t.h || '').split(':');
  if (!hList.map((x) => x.trim().toLowerCase()).includes('from') && sigHeader.key === 'dkim-signature') return { result: 'fail', d: t.d, reason: 'h= lacks from' };
  let data = selectHeaders(msg, hList, sigHeader).map((h) => canonHeader(h, hc)).join('');
  data += canonHeader(stripB(sigHeader), hc).replace(/\r\n$/, '');
  let key;
  try { key = await getKey(resolveTxt, t.s, t.d); } catch { return { result: 'temperror', d: t.d, reason: 'key lookup' }; }
  if (!key) return { result: 'fail', d: t.d, reason: 'key revoked' };
  const ok = verifySig(t.a, key, data, t.b || '');
  return { result: ok ? 'pass' : 'fail', d: t.d?.toLowerCase(), s: t.s, a: t.a, h: hList.map((x) => x.trim().toLowerCase()), reason: ok ? undefined : 'signature' };
}
export async function verifyDkim(msg, resolveTxt) {
  const out = [];
  for (const h of allHeaders(msg, 'dkim-signature')) out.push(await verifyDkimHeader(msg, h, resolveTxt));
  return out;
}

// ---------- ARC (RFC 8617 §5.2) ----------
export async function verifyArc(msg, resolveTxt) {
  const sets = {};
  for (const [key, slot] of [['arc-seal', 'as'], ['arc-message-signature', 'ams'], ['arc-authentication-results', 'aar']]) {
    for (const h of allHeaders(msg, key)) {
      const i = Number(slot === 'aar' ? /i\s*=\s*(\d+)/.exec(h.value)?.[1] : parseTags(h.value).i);
      sets[i] ??= {};
      if (sets[i][slot]) return { result: 'fail', reason: `duplicate ${key} i=${i}` };
      sets[i][slot] = h;
    }
  }
  const n = Math.max(0, ...Object.keys(sets).map(Number));
  if (n === 0) return { result: 'none' };
  if (n > 50) return { result: 'fail', reason: 'too many' };
  for (let i = 1; i <= n; i++) if (!sets[i]?.as || !sets[i]?.ams || !sets[i]?.aar) return { result: 'fail', reason: `incomplete set ${i}` };
  for (let i = 1; i <= n; i++) {
    const cv = parseTags(sets[i].as.value).cv;
    if (cv === 'fail' || (i === 1 && cv !== 'none') || (i > 1 && cv !== 'pass')) return { result: 'fail', reason: `cv=${cv} at ${i}` };
  }
  const ams = await verifyDkimHeader(msg, sets[n].ams, resolveTxt);
  if (ams.result !== 'pass') return { result: 'fail', reason: `AMS ${n} ${ams.reason}` };
  const sealers = [];
  for (let i = n; i >= 1; i--) {
    const t = parseTags(sets[i].as.value);
    let data = '';
    for (let j = 1; j <= i; j++) {
      data += canonHeaderRelaxed(sets[j].aar) + canonHeaderRelaxed(sets[j].ams);
      data += j === i ? canonHeaderRelaxed(stripB(sets[j].as)).replace(/\r\n$/, '') : canonHeaderRelaxed(sets[j].as);
    }
    let key;
    try { key = await getKey(resolveTxt, t.s, t.d); } catch { return { result: 'temperror', reason: `AS ${i} key` }; }
    if (!key || !verifySig(t.a, key, data, t.b || '')) return { result: 'fail', reason: `AS ${i} signature` };
    sealers.unshift(t.d.toLowerCase());
  }
  return { result: 'pass', instances: n, sealers, latestSealer: sealers[n - 1] };
}

// ---------- DMARC alignment (RFC 7489), simplified org-domain ----------
// Production: mailauth's bundled Public Suffix List. Here a short list is enough for the fixtures.
const TWO_LEVEL = new Set(['co.il', 'org.il', 'ac.il', 'net.il', 'co.uk', 'org.uk', 'com.sa', 'com.ae', 'com.jo', 'com.eg', 'com.ps']);
export function orgDomain(d) {
  const p = d.toLowerCase().split('.');
  return TWO_LEVEL.has(p.slice(-2).join('.')) ? p.slice(-3).join('.') : p.slice(-2).join('.');
}
export function fromAddress(msg) {
  const froms = allHeaders(msg, 'from');
  if (froms.length !== 1) return { error: 'from-count' }; // multiple From = refuse (RFC 7489 §6.6.1)
  const v = unfold(froms[0].value);
  const addrs = v.match(/[^\s<>"',;:]+@[^\s<>"',;:]+/g) || [];
  if (addrs.length !== 1) return { error: 'from-addresses' };
  const addr = addrs[0].toLowerCase();
  return { address: addr, domain: addr.split('@')[1] };
}
export async function dmarc(msg, dkimResults, spf, resolveTxt) {
  const from = fromAddress(msg);
  if (from.error) return { result: 'fail', reason: from.error };
  let policy = 'none';
  let rec = null;
  for (const name of [`_dmarc.${from.domain}`, `_dmarc.${orgDomain(from.domain)}`]) {
    try { const r = (await resolveTxt(name)).map((x) => x.join('')).find((x) => x.startsWith('v=DMARC1')); if (r) { rec = parseTags(r); break; } } catch {}
  }
  if (rec) policy = rec.p || 'none';
  const aligned = (d, mode) => (mode === 's' ? d === from.domain : orgDomain(d) === orgDomain(from.domain));
  const dkimAligned = dkimResults.some((r) => r.result === 'pass' && aligned(r.d, rec?.adkim));
  const spfAligned = spf?.result === 'pass' && aligned(spf.domain, rec?.aspf);
  return { result: rec && (dkimAligned || spfAligned) ? 'pass' : rec ? 'fail' : 'none', policy, from: from.address, dkimAligned, spfAligned };
}

// ---------- Cloudflare's verdict: first Authentication-Results only (RFC 8601; CF docs) ----------
export function cloudflareVerdict(msg) {
  const first = msg.headers.find((h) => h.key === 'authentication-results');
  if (!first) return null;
  const v = unfold(first.value);
  if (!/^\s*mx\.cloudflare\.net\s*;/i.test(v)) return null; // the first one must be CF's, never search further
  const pick = (m) => { const r = new RegExp(`\\b${m}=(\\w+)([^;]*)`, 'i').exec(v); return r ? { result: r[1].toLowerCase(), props: r[2] } : null; };
  const spf = pick('spf');
  return {
    spf: spf && { result: spf.result, domain: /smtp\.mailfrom=(?:[^@\s;]*@)?([^\s;]+)/i.exec(spf.props)?.[1]?.toLowerCase() },
    dkim: pick('dkim')?.result, dmarc: pick('dmarc')?.result, arc: pick('arc')?.result,
  };
}

// ---------- Worker → API envelope signature (not over the body: hashing 25 MiB busts the Worker CPU budget) ----------
export function signEnvelope(secret, env) {
  const base = [env.ts, env.from, env.to, env.size, env.messageIdHash].join('\n');
  return crypto.createHmac('sha256', secret).update(base).digest('base64url');
}
export function checkEnvelope(secret, env, sig, now = Date.now(), actualSize) {
  const good = signEnvelope(secret, env);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return 'bad-signature';
  if (Math.abs(now - Number(env.ts)) > 5 * 60_000) return 'stale';
  if (actualSize != null && Number(env.size) !== actualSize) return 'size-mismatch';
  return 'ok';
}
