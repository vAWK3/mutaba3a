import { authenticate, type AuthenticateResult } from 'mailauth';
import { TLDTS_OPTS } from 'mailauth/lib/tools.js';
import { getDomain } from 'tldts';
import { allHeaders, firstHeader, parseTags, unfold, type Message } from './mime.js';

/**
 * MUT-1073 (spike MUT-1068 §4, D2/D3), MUT-1129: who signed the mail. DKIM and ARC are checked by mailauth, the org-domain
 * cut for DMARC alignment by the full Public Suffix List (tldts, mailauth's), and Cloudflare's first Authentication-Results
 * is read here. The production rule is "ours and Cloudflare's must both say pass", so this never stands alone.
 */


export type ResolveTxt = (name: string) => Promise<string[][]>;

// ---------- DKIM and ARC: mailauth (MUT-1129) ----------
// mailauth does the canonicalization, key lookup and signature checks (RFC 6376, 8301, 8463, 8617). What stays ours is
// the policy on top: rsa-sha1 refused (rejectRsaSha1), keys under 1024 bits refused (minBitLength), at most
// MAX_DKIM_SIGNATURES checked, `l=` refused (a body that can be appended to), and the "ours and Cloudflare's must both
// pass" rule in attribute.ts. DNS goes through the injected resolver, so tests pin the keys (fixtures' dns.json).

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

export type ArcResult = { result: 'none' } | { result: 'fail' | 'temperror'; reason: string } | { result: 'pass'; instances: number; sealers: string[]; latestSealer: string };

/** At most this many DKIM signatures are checked (each costs a DNS lookup and a body hash). */
export const MAX_DKIM_SIGNATURES = 8;

/** The message as the bytes that arrived (headers as received, then the body), for mailauth. */
export function rawOf(msg: Message): Buffer {
  return Buffer.from(`${msg.headers.map((h) => h.raw).join('')}\r\n${msg.body}`, 'latin1');
}

/** mailauth's resolver takes (name, rrtype); only TXT is ever asked (SPF and DMARC are off: Cloudflare's SPF is read from its header). */
function mailauthResolver(resolveTxt: ResolveTxt) {
  return async (name: string, rrtype: string): Promise<string[][]> => {
    if (rrtype.toUpperCase() !== 'TXT') throw Object.assign(new Error('ENODATA'), { code: 'ENODATA' });
    return resolveTxt(name);
  };
}

const keyOf = (value: string | undefined) => (value ?? '').replace(/\s+/g, '');

export interface MessageAuth {
  dkim: DkimResult[];
  arc: ArcResult;
}

export async function authenticateMessage(msg: Message, resolveTxt: ResolveTxt): Promise<MessageAuth> {
  const out = await authenticate(rawOf(msg), {
    resolver: mailauthResolver(resolveTxt),
    disableDmarc: true,
    disableBimi: true,
    rejectRsaSha1: true,
    minBitLength: 1024,
    maxSignatures: MAX_DKIM_SIGNATURES,
    mta: 'receiver.invalid', // only the label mailauth puts in an Authentication-Results header
  });

  // The signature headers by b=, for the h= list and the l= refusal (mailauth reports the b= it verified).
  const byB = new Map<string, Record<string, string>>();
  for (const h of allHeaders(msg, 'dkim-signature')) {
    const t = parseTags(h.value);
    byB.set(keyOf(t.b), t);
  }
  const dkim: DkimResult[] = [];
  for (const r of out.dkim.results.slice(0, MAX_DKIM_SIGNATURES)) {
    const tags = byB.get(keyOf(r.signature)) ?? {};
    const d = (r.signingDomain ?? tags.d ?? '').toLowerCase();
    const h = (tags.h ?? '').split(':').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const base = { d, h, ...(r.selector ? { s: r.selector } : {}), ...(r.algo ? { a: r.algo } : {}) };
    if (tags.l !== undefined) {
      dkim.push({ ...base, result: 'neutral', reason: 'l= refused' });
      continue;
    }
    const status = r.status.result;
    const result: DkimResult['result'] = status === 'pass' ? 'pass' : status === 'temperror' || status === 'temperr' ? 'temperror' : 'fail';
    dkim.push(result === 'pass' ? { ...base, result } : { ...base, result, reason: r.status.comment ?? status });
  }
  return { dkim, arc: arcResultOf(msg, out.arc) };
}

function arcResultOf(msg: Message, arc: AuthenticateResult['arc']): ArcResult {
  if (!arc) return { result: 'none' };
  const status = arc.status.result;
  if (status === 'none') return { result: 'none' };
  if (status === 'temperror' || status === 'temperr') return { result: 'temperror', reason: arc.status.comment ?? 'temperror' };
  if (status !== 'pass') return { result: 'fail', reason: arc.status.comment ?? status };
  // Sealers, oldest first: the d= of each ARC-Seal by instance (mailauth has verified every seal).
  const byInstance = new Map<number, string>();
  for (const h of allHeaders(msg, 'arc-seal')) {
    const t = parseTags(h.value);
    byInstance.set(Number(t.i), (t.d ?? '').toLowerCase());
  }
  const sealers = [...byInstance.entries()].sort((a, b) => a[0] - b[0]).map(([, d]) => d);
  return { result: 'pass', instances: sealers.length, sealers, latestSealer: sealers[sealers.length - 1] ?? '' };
}

export async function verifyDkim(msg: Message, resolveTxt: ResolveTxt): Promise<DkimResult[]> {
  return (await authenticateMessage(msg, resolveTxt)).dkim;
}

export async function verifyArc(msg: Message, resolveTxt: ResolveTxt): Promise<ArcResult> {
  return (await authenticateMessage(msg, resolveTxt)).arc;
}

// ---------- DMARC alignment (RFC 7489) ----------

/** The organizational domain, from the full Public Suffix List (ICANN and private sections, as mailauth cuts it). */
export function orgDomain(domain: string): string {
  const d = domain.toLowerCase().replace(/\.$/, '');
  return getDomain(d, TLDTS_OPTS) || d;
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

/** The header's results, one string each: comments dropped, split at the semicolons outside quotes (RFC 8601). */
function authResults(value: string): string[] {
  const out: string[] = [];
  let current = '';
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === '\\' && (quoted || depth > 0)) {
      if (depth === 0) current += value.slice(i, i + 2);
      i += 1;
    } else if (depth > 0) {
      if (c === '(') depth += 1;
      else if (c === ')') depth -= 1;
    } else if (c === '"') {
      quoted = !quoted;
      current += c;
    } else if (c === '(' && !quoted) {
      depth = 1;
      current += ' ';
    } else if (c === ';' && !quoted) {
      out.push(current.trim());
      current = '';
    } else current += c;
  }
  if (depth > 0 || quoted) return []; // a comment or a quote left open hides what follows it: nothing here is trusted
  out.push(current.trim());
  return out;
}

/**
 * The envelope sender's SPF result. Cloudflare writes one for the HELO name first (usually `none`, `smtp.helo=`), then
 * the sender's (`smtp.mailfrom=`): only the second says anything about who sent it. None of them, or more than one that
 * claims a sender (the address is the sender's own text), is `none`.
 */
function senderSpf(results: readonly string[]): SpfVerdict | null {
  const spf = results.filter((r) => /^spf=/i.test(r));
  if (spf.length === 0) return null;
  const senders = spf.flatMap((r) => {
    const m = /^spf=(\w+)\s(?:.*\s)?smtp\.mailfrom=(.+)$/i.exec(r);
    // Named twice in one result: neither is believed.
    if (m && r.toLowerCase().split('smtp.mailfrom=').length > 2) return [{ result: 'none', domain: undefined }];
    return m ? [{ result: m[1]!.toLowerCase(), domain: /^[a-z0-9.-]+/i.exec(m[2]!.slice(m[2]!.lastIndexOf('@') + 1))?.[0].toLowerCase() }] : [];
  });
  return senders.length === 1 ? senders[0]! : { result: 'none', domain: undefined };
}

export function cloudflareVerdict(msg: Pick<Message, 'headers'>): CloudflareVerdict | null {
  const first = firstHeader(msg, 'authentication-results');
  if (!first) return null;
  const v = unfold(first.value);
  if (!new RegExp(`^\\s*${CLOUDFLARE_AUTHSERV_ID.replace(/\./g, '\\.')}\\s*;`, 'i').test(v)) return null;
  const results = authResults(v);
  const pick = (m: string) => results.map((r) => new RegExp(`^${m}=(\\w+)`, 'i').exec(r)?.[1]?.toLowerCase()).find((r) => r !== undefined);
  return {
    spf: senderSpf(results),
    dkim: pick('dkim'),
    dmarc: pick('dmarc'),
    arc: pick('arc'),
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
