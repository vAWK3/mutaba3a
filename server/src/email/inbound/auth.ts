import crypto from 'node:crypto';
import { allHeaders, firstHeader, parseTags, unfold, type Header, type Message } from './mime.js';

/**
 * MUT-1073 (spike MUT-1068 §4, D2/D3): who signed the mail. Ported from the spike's `mail.mjs` (dependency-free,
 * node:crypto). DKIM (RFC 6376, rsa-sha256 and ed25519-sha256 per RFC 8463), ARC (RFC 8617 §5.2), DMARC alignment
 * (RFC 7489) and Cloudflare's first Authentication-Results. The production rule is "ours and Cloudflare's must both
 * say pass", so this never stands alone.
 *
 * Refused on purpose: rsa-sha1, keys under 1024 bits, `l=` (a body that can be appended to), a DKIM-Signature whose
 * h= lacks From. DNS goes through an injected resolver, so tests pin the keys (fixtures' dns.json).
 */

export type ResolveTxt = (name: string) => Promise<string[][]>;

// ---------- canonicalization (RFC 6376 §3.4) ----------
function canonHeaderRelaxed(h: Pick<Header, 'key' | 'value'>): string {
  const v = h.value.replace(/\r\n/g, '').replace(/[ \t]+/g, ' ').trim();
  return `${h.key}:${v}\r\n`;
}
const canonHeader = (h: Header, alg: string): string => (alg === 'relaxed' ? canonHeaderRelaxed(h) : h.raw);

export function canonBody(body: string, alg: string): string {
  let b = body;
  if (alg === 'relaxed') {
    b = b
      .split('\r\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').replace(/ $/, ''))
      .join('\r\n');
    b = b.replace(/(\r\n)*$/, '');
    return b === '' ? '' : `${b}\r\n`;
  }
  b = b.replace(/(\r\n)*$/, '');
  return `${b}\r\n`;
}

/** Headers named in h=, bottom-up, each instance used once (RFC 6376 §5.4.2). */
function selectHeaders(msg: Message, hList: string[], exclude: Header): Header[] {
  const used = new Set<number>();
  const out: Header[] = [];
  for (const name of hList) {
    const key = name.trim().toLowerCase();
    for (let i = msg.headers.length - 1; i >= 0; i--) {
      const h = msg.headers[i]!;
      if (h.key === key && !used.has(i) && h !== exclude) {
        used.add(i);
        out.push(h);
        break;
      }
    }
  }
  return out;
}

/** b= is treated as empty; bh= stays (`b\s*=` needs = right after b). */
const B_TAG = /((?:^|[;:])\s*b\s*=)[^;]*/;
const stripB = (h: Header): Header => ({ ...h, value: h.value.replace(B_TAG, '$1'), raw: h.raw.replace(B_TAG, '$1') });

// ---------- keys ----------
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

interface DkimKey {
  k: 'rsa' | 'ed25519';
  key: crypto.KeyObject;
}

async function getKey(resolveTxt: ResolveTxt, selector: string, domain: string): Promise<DkimKey | null> {
  const recs = await resolveTxt(`${selector}._domainkey.${domain}`);
  const first = recs[0];
  if (!first) return null;
  const tags = parseTags(first.join(''));
  if (!tags.p) return null;
  const der = Buffer.from(tags.p.replace(/\s+/g, ''), 'base64');
  if ((tags.k || 'rsa') === 'ed25519') return { k: 'ed25519', key: crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, der]), format: 'der', type: 'spki' }) };
  return { k: 'rsa', key: crypto.createPublicKey({ key: der, format: 'der', type: 'spki' }) };
}

function verifySig(a: string | undefined, keyObj: DkimKey, data: string, sigB64: string): boolean {
  const sig = Buffer.from(sigB64.replace(/\s+/g, ''), 'base64');
  if (a === 'ed25519-sha256' && keyObj.k === 'ed25519') {
    // RFC 8463: ed25519 signs the SHA-256 of the canonical data.
    return crypto.verify(null, crypto.createHash('sha256').update(data, 'latin1').digest(), keyObj.key, sig);
  }
  if (a === 'rsa-sha256' && keyObj.k === 'rsa') {
    const bits = keyObj.key.asymmetricKeyDetails?.modulusLength ?? 0;
    if (bits < 1024) return false;
    return crypto.verify('sha256', Buffer.from(data, 'latin1'), keyObj.key, sig);
  }
  return false; // rsa-sha1 and anything else
}

// ---------- DKIM and ARC-Message-Signature (same algorithm) ----------
export interface DkimResult {
  result: 'pass' | 'fail' | 'neutral' | 'temperror';
  /** Lower-case signing domain. */
  d: string;
  s?: string;
  a?: string;
  /** Lower-case header names the signature covers. */
  h: string[];
  reason?: string;
}

export async function verifyDkimHeader(msg: Message, sigHeader: Header, resolveTxt: ResolveTxt): Promise<DkimResult> {
  const t = parseTags(sigHeader.value);
  const d = (t.d ?? '').toLowerCase();
  const hList = (t.h ?? '').split(':').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const [hc = 'simple', bc = 'simple'] = (t.c || 'simple/simple').split('/');
  if (t.l) return { result: 'neutral', d, h: hList, reason: 'l= refused' };
  const bh = crypto.createHash('sha256').update(canonBody(msg.body, bc), 'latin1').digest('base64');
  if (bh !== (t.bh ?? '').replace(/\s+/g, '')) return { result: 'fail', d, h: hList, reason: 'body hash' };
  if (sigHeader.key === 'dkim-signature' && !hList.includes('from')) return { result: 'fail', d, h: hList, reason: 'h= lacks from' };
  let data = selectHeaders(msg, hList, sigHeader)
    .map((h) => canonHeader(h, hc))
    .join('');
  data += canonHeader(stripB(sigHeader), hc).replace(/\r\n$/, '');
  let key: DkimKey | null;
  try {
    key = await getKey(resolveTxt, t.s ?? '', d);
  } catch {
    return { result: 'temperror', d, h: hList, reason: 'key lookup' };
  }
  if (!key) return { result: 'fail', d, h: hList, reason: 'key revoked' };
  const ok = verifySig(t.a, key, data, t.b ?? '');
  return { result: ok ? 'pass' : 'fail', d, h: hList, ...(t.s ? { s: t.s } : {}), ...(t.a ? { a: t.a } : {}), ...(ok ? {} : { reason: 'signature' }) };
}

/** At most this many DKIM signatures are checked (each costs a DNS lookup and a body hash). */
export const MAX_DKIM_SIGNATURES = 8;

export async function verifyDkim(msg: Message, resolveTxt: ResolveTxt): Promise<DkimResult[]> {
  const out: DkimResult[] = [];
  for (const h of allHeaders(msg, 'dkim-signature').slice(0, MAX_DKIM_SIGNATURES)) out.push(await verifyDkimHeader(msg, h, resolveTxt));
  return out;
}

// ---------- ARC (RFC 8617 §5.2) ----------
export type ArcResult = { result: 'none' } | { result: 'fail' | 'temperror'; reason: string } | { result: 'pass'; instances: number; sealers: string[]; latestSealer: string };

export async function verifyArc(msg: Message, resolveTxt: ResolveTxt): Promise<ArcResult> {
  const sets: Record<number, { as?: Header; ams?: Header; aar?: Header }> = {};
  const slots = [
    ['arc-seal', 'as'],
    ['arc-message-signature', 'ams'],
    ['arc-authentication-results', 'aar'],
  ] as const;
  for (const [key, slot] of slots) {
    for (const h of allHeaders(msg, key)) {
      const i = Number(slot === 'aar' ? /i\s*=\s*(\d+)/.exec(h.value)?.[1] : parseTags(h.value).i);
      if (!Number.isInteger(i) || i < 1) return { result: 'fail', reason: `bad ${key} instance` };
      const set = (sets[i] ??= {});
      if (set[slot]) return { result: 'fail', reason: `duplicate ${key} i=${i}` };
      set[slot] = h;
    }
  }
  const n = Math.max(0, ...Object.keys(sets).map(Number));
  if (n === 0) return { result: 'none' };
  if (n > 50) return { result: 'fail', reason: 'too many' };
  for (let i = 1; i <= n; i++) if (!sets[i]?.as || !sets[i]?.ams || !sets[i]?.aar) return { result: 'fail', reason: `incomplete set ${i}` };
  for (let i = 1; i <= n; i++) {
    const cv = parseTags(sets[i]!.as!.value).cv;
    if (cv === 'fail' || (i === 1 && cv !== 'none') || (i > 1 && cv !== 'pass')) return { result: 'fail', reason: `cv=${cv} at ${i}` };
  }
  const ams = await verifyDkimHeader(msg, sets[n]!.ams!, resolveTxt);
  if (ams.result !== 'pass') return { result: 'fail', reason: `AMS ${n} ${ams.reason ?? ams.result}` };
  const sealers: string[] = [];
  for (let i = n; i >= 1; i--) {
    const t = parseTags(sets[i]!.as!.value);
    let data = '';
    for (let j = 1; j <= i; j++) {
      const set = sets[j]!;
      data += canonHeaderRelaxed(set.aar!) + canonHeaderRelaxed(set.ams!);
      data += j === i ? canonHeaderRelaxed(stripB(set.as!)).replace(/\r\n$/, '') : canonHeaderRelaxed(set.as!);
    }
    let key: DkimKey | null;
    try {
      key = await getKey(resolveTxt, t.s ?? '', (t.d ?? '').toLowerCase());
    } catch {
      return { result: 'temperror', reason: `AS ${i} key` };
    }
    if (!key || !verifySig(t.a, key, data, t.b ?? '')) return { result: 'fail', reason: `AS ${i} signature` };
    sealers.unshift((t.d ?? '').toLowerCase());
  }
  return { result: 'pass', instances: n, sealers, latestSealer: sealers[n - 1]! };
}

// ---------- DMARC alignment (RFC 7489) ----------

/**
 * Public suffixes with a second level that people register under, for the org-domain cut. The spike's short list,
 * widened to the region's and the big shared-hosting suffixes. Tech debt (filed): swap for the full Public Suffix List
 * (mailauth's) once the dependency is installed. A suffix missing here only ever makes alignment stricter for
 * `<x>.<suffix>` senders except under shared-hosting suffixes, which is why those are listed.
 */
const MULTI_LEVEL_SUFFIXES: ReadonlySet<string> = new Set([
  'co.il', 'org.il', 'ac.il', 'net.il', 'gov.il', 'muni.il', 'k12.il',
  'com.ps', 'org.ps', 'net.ps', 'edu.ps', 'gov.ps',
  'com.sa', 'org.sa', 'net.sa', 'edu.sa', 'gov.sa',
  'com.jo', 'org.jo', 'net.jo', 'edu.jo', 'gov.jo',
  'com.eg', 'org.eg', 'net.eg', 'edu.eg', 'gov.eg',
  'com.lb', 'org.lb', 'net.lb', 'edu.lb', 'gov.lb',
  'co.ae', 'com.ae', 'org.ae', 'net.ae', 'gov.ae',
  'com.qa', 'com.kw', 'com.bh', 'com.om', 'com.tr', 'com.cy',
  'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au', 'co.nz', 'co.za', 'co.in', 'co.jp', 'com.br', 'com.mx', 'com.cn',
  'github.io', 'gitlab.io', 'netlify.app', 'vercel.app', 'pages.dev', 'workers.dev', 'herokuapp.com', 'appspot.com', 'web.app', 'firebaseapp.com', 'azurewebsites.net', 'blogspot.com', 'wordpress.com', 'onmicrosoft.com',
]);

export function orgDomain(domain: string): string {
  const p = domain.toLowerCase().replace(/\.$/, '').split('.');
  return MULTI_LEVEL_SUFFIXES.has(p.slice(-2).join('.')) ? p.slice(-3).join('.') : p.slice(-2).join('.');
}

export type FromAddress = { address: string; domain: string; error?: undefined } | { error: 'from-count' | 'from-addresses'; address?: undefined; domain?: undefined };

/** The single From address; two From headers or two addresses in one are refused (RFC 7489 §6.6.1). */
export function fromAddress(msg: Pick<Message, 'headers'>): FromAddress {
  const froms = allHeaders(msg, 'from');
  if (froms.length !== 1) return { error: 'from-count' };
  const v = unfold(froms[0]!.value);
  const addrs = v.match(/[^\s<>"',;:]+@[^\s<>"',;:]+/g) ?? [];
  if (addrs.length !== 1) return { error: 'from-addresses' };
  const address = addrs[0]!.toLowerCase();
  return { address, domain: address.slice(address.lastIndexOf('@') + 1) };
}

export interface SpfVerdict {
  result: string;
  domain: string | undefined;
}

export interface DmarcResult {
  result: 'pass' | 'fail' | 'none';
  policy: string;
  dkimAligned: boolean;
  spfAligned: boolean;
  reason?: string;
}

export async function dmarc(msg: Message, dkimResults: readonly DkimResult[], spf: SpfVerdict | null, resolveTxt: ResolveTxt): Promise<DmarcResult> {
  const from = fromAddress(msg);
  if (from.error !== undefined) return { result: 'fail', policy: 'none', dkimAligned: false, spfAligned: false, reason: from.error };
  let rec: Record<string, string> | null = null;
  for (const name of [`_dmarc.${from.domain}`, `_dmarc.${orgDomain(from.domain)}`]) {
    try {
      const r = (await resolveTxt(name)).map((x) => x.join('')).find((x) => x.startsWith('v=DMARC1'));
      if (r) {
        rec = parseTags(r);
        break;
      }
    } catch {
      // NXDOMAIN or timeout: no record at that name
    }
  }
  const policy = rec?.p ?? 'none';
  const aligned = (d: string | undefined, mode: string | undefined) => Boolean(d) && (mode === 's' ? d === from.domain : orgDomain(d!) === orgDomain(from.domain));
  const dkimAligned = dkimResults.some((r) => r.result === 'pass' && aligned(r.d, rec?.adkim));
  const spfAligned = spf?.result === 'pass' && aligned(spf.domain, rec?.aspf);
  return { result: rec && (dkimAligned || spfAligned) ? 'pass' : rec ? 'fail' : 'none', policy, dkimAligned, spfAligned };
}

// ---------- Cloudflare's verdict: the FIRST Authentication-Results only ----------

/** Cloudflare Email Routing's authserv-id; a header further down (or a forged one) is never read. */
export const CLOUDFLARE_AUTHSERV_ID = 'mx.cloudflare.net';

export interface CloudflareVerdict {
  spf: SpfVerdict | null;
  dkim: string | undefined;
  dmarc: string | undefined;
  arc: string | undefined;
}

export function cloudflareVerdict(msg: Pick<Message, 'headers'>): CloudflareVerdict | null {
  const first = firstHeader(msg, 'authentication-results');
  if (!first) return null;
  const v = unfold(first.value);
  if (!new RegExp(`^\\s*${CLOUDFLARE_AUTHSERV_ID.replace(/\./g, '\\.')}\\s*;`, 'i').test(v)) return null;
  const pick = (m: string) => {
    const r = new RegExp(`\\b${m}=(\\w+)([^;]*)`, 'i').exec(v);
    return r ? { result: r[1]!.toLowerCase(), props: r[2] ?? '' } : null;
  };
  const spf = pick('spf');
  return {
    spf: spf ? { result: spf.result, domain: /smtp\.mailfrom=(?:[^@\s;]*@)?([^\s;]+)/i.exec(spf.props)?.[1]?.toLowerCase() } : null,
    dkim: pick('dkim')?.result,
    dmarc: pick('dmarc')?.result,
    arc: pick('arc')?.result,
  };
}

/** Production DNS: TXT lookups with a deadline, so a slow resolver can't hold a task. */
export function systemResolver(timeoutMs = 5_000): ResolveTxt {
  return async (name) => {
    const { Resolver } = await import('node:dns/promises');
    const resolver = new Resolver({ timeout: timeoutMs, tries: 2 });
    return resolver.resolveTxt(name);
  };
}
