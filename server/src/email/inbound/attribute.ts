import { RECEIPTS_ADDRESS, senderEmailKey } from '../../receipt-email/senders.js';
import { authenticateMessage, cloudflareVerdict, dmarc, fromAddress, orgDomain, type CloudflareVerdict, type ResolveTxt } from './auth.js';
import { allHeaders, bodyText, firstHeader, headerText, htmlToText, parseMime, type Message } from './mime.js';

/**
 * MUT-1073 (spike MUT-1068 §4, plan D3, ADR-390): who sent an inbound email, ported from the spike's `attribute.mjs`.
 *
 *   0. Cloudflare's FIRST Authentication-Results (authserv-id mx.cloudflare.net), never one further down. SPF is its
 *      verdict (only the MX can check it); DKIM, DMARC and ARC we recompute; DMARC must pass in both.
 *   1. Gmail's forwarding confirmation (MUT-1088 stores it): From forwarding-noreply@google.com, DKIM d=google.com over
 *      From and Subject, DMARC pass, the requester a live sender, and a link on a Google host.
 *   2. Manual forward: one From, aligned DMARC pass, the From's key is a live sender, an aligned DKIM signature that
 *      passes (SPF alone never files), AND To or Cc names receipts@mtb3a.cloud (a Bcc-only forward does not file). Where
 *      the signature covers To/Cc, the signed header is what is checked, so a To added on top of a re-sent old mail does
 *      not count. Where it covers neither (Exchange Online signs From, Subject, Date and Message-ID only; ADR-733) the
 *      header is taken as written, and a re-sent mail is kept out by two more checks (ADR-734): Cloudflare's SPF pass
 *      for the From's domain (it left the sender's own provider) and a signed Date no older than 30 days (the date of
 *      the forward itself, so an old receipt forwarded today files).
 *   3. Gmail automatic forward: the envelope `<user>+caf_=receipts=mtb3a.cloud@<domain>`, Cloudflare's SPF pass for that
 *      domain, a valid ARC chain whose latest seal is google.com, and `<user>@<domain>` a live sender. Identity from
 *      the envelope only, never X-Forwarded-For.
 *   4. Outlook Redirect and other unsigned forwarders: dropped (AUTO_UNATTRIBUTABLE).
 *
 * `liveSender` is receipt-email/access.ts `liveSenderFor`: a VERIFIED sender whose owner can still write to its
 * profile. Nothing files unless it returned a sender here (MUT-1072's rule).
 */

export type AttributionMode = 'MANUAL' | 'AUTO';

export type Attribution<S> =
  | { outcome: 'FILE'; mode: AttributionMode; sender: S; checks: AttributionChecks; /** Manual only: the aligned signature does not cover To/Cc (Exchange Online), so the naming of receipts@ is unsigned. */ toUnsigned?: boolean; signed?: string[] }
  | { outcome: 'GMAIL_CONFIRMATION'; sender: S; requester: string; code: string; url: string; checks: AttributionChecks }
  /** The From is a live sender, but To/Cc doesn't name us (a Bcc, or a re-sent old mail), or no aligned signature passed. */
  | { outcome: 'NOT_ADDRESSED'; sender: S; checks: AttributionChecks; reason: 'not_named' | 'no_signature' | 'spf_not_aligned' | 'stale'; signed: string[] }
  | { outcome: 'UNKNOWN_SENDER' | 'SPOOFED' | 'AUTO_UNATTRIBUTABLE' | 'REFUSED'; reason: string; checks?: AttributionChecks };

/** Codes only: never an address, a subject or a body (plan D9). */
export interface AttributionChecks {
  dkim: string[];
  arc: string;
  dmarc: string;
  cfDmarc: string | undefined;
}

export interface AttributionContext<S> {
  resolveTxt: ResolveTxt;
  /** liveSenderFor(store, key, now, …): the sender if it may file now, else null. */
  /** `address` (the From, the confirmation's requester, the forwarder) lets the intake fall back to the account email (MUT-1304). */
  liveSender: (emailKey: string, address?: string) => Promise<S | null>;
  /** MUT-1088: Gmail automatic forwards (EMAIL_RECEIPTS_AUTO_FORWARD, default on); off, they are AUTO_UNATTRIBUTABLE. */
  autoForward: boolean;
  /** The clock for the unsigned-To age limit (ADR-734); defaults to the present. */
  now?: Date;
}

/** ADR-734: how old, and how far ahead (sender clock), a signed Date may be where To/Cc is unsigned. */
const UNSIGNED_TO_MAX_AGE_MS = 30 * 24 * 3_600_000;
const CLOCK_SKEW_MS = 24 * 3_600_000;

export interface Envelope {
  from: string;
  to: string;
}

/** Gmail's automatic-forward envelope: `<user>+caf_=<to-local>=<to-domain>@<user-domain>`. */
export function gmailForwarder(envelopeFrom: string | undefined): { user: string; forwardedTo: string; domain: string } | null {
  const m = /^(.+?)\+caf_=([^=@]+)=([^=@]+)@([^@]+)$/i.exec(envelopeFrom ?? '');
  if (!m) return null;
  return { user: `${m[1]}@${m[4]}`.toLowerCase(), forwardedTo: `${m[2]}@${m[3]}`.toLowerCase(), domain: m[4]!.toLowerCase() };
}

/** Where Gmail's confirmation link may point (plan MUT-1088): anything else is dropped, never stored or shown. */
export const GMAIL_CONFIRM_HOSTS: ReadonlySet<string> = new Set(['mail-settings.google.com', 'mail.google.com']);

/** The link, if it is an https Google confirmation link (`/mail/vf-…` on a GMAIL_CONFIRM_HOSTS host, no credentials, no port). */
export function gmailConfirmUrl(candidate: string): string | null {
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !GMAIL_CONFIRM_HOSTS.has(url.hostname)) return null;
  return url.pathname.startsWith('/mail/vf-') ? url.toString() : null;
}

const EMAIL_IN_TEXT = /[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** Bounded lengths: no backtracking blow-up on a long token (the body is Google-signed, but stays cheap anyway). */
const CONFIRM_LINK = /https:\/\/[^\s"'<>()/]{1,100}\/mail\/vf-[^\s"'<>]{1,2000}/g;

/**
 * Gmail's forwarding confirmation, by language-independent signals (spike MUT-1068 §4.5): the (#code) and the
 * requester (the last address) in the Subject, the vf- link in the decoded body (plain, else HTML; base64 or
 * quoted-printable). The requester is ASCII only, so a Hebrew or Arabic prefix glued to it ("מ-alice@…") is not part
 * of it. No code, no requester or no Google link: null (dropped).
 */
export function parseGmailConfirmation(msg: Message): { code: string; requester: string; url: string } | null {
  const subject = headerText(msg, 'subject') ?? '';
  const code = /\(#(\d{6,12})\)/.exec(subject)?.[1];
  const requester = [...subject.matchAll(EMAIL_IN_TEXT)].at(-1)?.[0];
  if (!code || !requester) return null;
  const root = parseMime(msg);
  const url = confirmLinkIn(bodyText(root, 'plain') ?? '') ?? confirmLinkIn(htmlToText(bodyText(root, 'html') ?? ''));
  return url ? { code, requester: requester.toLowerCase(), url } : null;
}

function confirmLinkIn(text: string): string | null {
  for (const m of text.matchAll(CONFIRM_LINK)) {
    const url = gmailConfirmUrl(m[0].replace(/[.,;:!?]+$/, ''));
    if (url) return url;
  }
  return null;
}

const namesUs = (value: string) => value.toLowerCase().includes(RECEIPTS_ADDRESS);

/** DKIM, ARC and DMARC over a message Cloudflare passed on; `dmarcPass` = ours and Cloudflare's both pass (rule 0). */
async function authOf(msg: Message, cf: CloudflareVerdict, resolveTxt: ResolveTxt) {
  const { dkim, arc } = await authenticateMessage(msg, resolveTxt);
  const dm = await dmarc(msg, dkim, cf.spf, resolveTxt);
  const checks: AttributionChecks = { dkim: dkim.map((d) => d.result), arc: arc.result, dmarc: dm.result, cfDmarc: cf.dmarc };
  return { dkim, arc, checks, dmarcPass: dm.result === 'pass' && cf.dmarc === 'pass' };
}

/**
 * MUT-1510 (epic MUT-1238): whether the From is who sent the mail, by this file's identity rule (rule 2 without the
 * sender list): Cloudflare's first Authentication-Results, one From, and an aligned DMARC pass, ours and Cloudflare's
 * (SPF counts through Cloudflare's verdict, DKIM we verify). The support desk keys nothing by a sender that fails it.
 */
export type FromVerdict =
  | { verified: true; address: string; checks: AttributionChecks }
  | { verified: false; reason: 'no_cloudflare_verdict' | 'from-count' | 'from-addresses' | 'dmarc'; checks?: AttributionChecks };

export async function verifiedFrom(msg: Message, resolveTxt: ResolveTxt): Promise<FromVerdict> {
  const cf = cloudflareVerdict(msg);
  if (!cf) return { verified: false, reason: 'no_cloudflare_verdict' };
  const from = fromAddress(msg);
  if (from.error !== undefined) return { verified: false, reason: from.error };
  const { checks, dmarcPass } = await authOf(msg, cf, resolveTxt);
  return dmarcPass ? { verified: true, address: from.address, checks } : { verified: false, reason: 'dmarc', checks };
}

export async function attribute<S>(msg: Message, envelope: Envelope, ctx: AttributionContext<S>): Promise<Attribution<S>> {
  const cf = cloudflareVerdict(msg);
  if (!cf) return { outcome: 'REFUSED', reason: 'no_cloudflare_verdict' };
  if (envelope.to.trim().toLowerCase() !== RECEIPTS_ADDRESS) return { outcome: 'REFUSED', reason: 'not_our_address' };
  const { dkim, arc, checks, dmarcPass } = await authOf(msg, cf, ctx.resolveTxt);
  const from = fromAddress(msg);

  // 1. Gmail's forwarding confirmation (stored by MUT-1088).
  if (from.address === 'forwarding-noreply@google.com') {
    // Google's own signature, over the Subject the requester and code are read from (the body is covered by bh=; l= is refused).
    const googleSigned = dkim.some((d) => d.result === 'pass' && d.d === 'google.com' && d.h.includes('from') && d.h.includes('subject'));
    if (!googleSigned || !dmarcPass) return { outcome: 'SPOOFED', reason: 'confirmation_not_google_signed', checks };
    const conf = parseGmailConfirmation(msg);
    if (!conf) return { outcome: 'UNKNOWN_SENDER', reason: 'confirmation_unreadable', checks };
    const sender = await ctx.liveSender(senderEmailKey(conf.requester), conf.requester);
    if (!sender) return { outcome: 'UNKNOWN_SENDER', reason: 'confirmation_unknown_requester', checks };
    return { outcome: 'GMAIL_CONFIRMATION', sender, requester: conf.requester, code: conf.code, url: conf.url, checks };
  }

  // 2. Manual forward (an Outlook rule set to "Forward to" sends a new message From the person, so it lands here too).
  if (dmarcPass && from.error === undefined) {
    const sender = await ctx.liveSender(senderEmailKey(from.address), from.address);
    if (sender) {
      const aligned = dkim.filter((d) => d.result === 'pass' && orgDomain(d.d) === orgDomain(from.domain));
      const signed = [...new Set(aligned.flatMap((d) => d.h))].filter((h) => /^[a-z0-9-]{1,30}$/.test(h)).sort().slice(0, 16);
      if (aligned.length === 0) return { outcome: 'NOT_ADDRESSED', sender, checks, reason: 'no_signature', signed };
      // DKIM signs a header's LAST instance (RFC 6376 §5.4.2): where To/Cc is covered, only that one counts.
      const covered = ['to', 'cc'].filter((k) => aligned.some((d) => d.h.includes(k)));
      const named = covered.length
        ? covered.some((k) => namesUs(allHeaders(msg, k).at(-1)?.value ?? ''))
        : ['to', 'cc'].some((k) => allHeaders(msg, k).some((h) => namesUs(h.value)));
      if (!named) return { outcome: 'NOT_ADDRESSED', sender, checks, reason: 'not_named', signed };
      if (covered.length === 0) {
        // ADR-734: To/Cc proves nothing here, so the mail must have left the sender's own provider, and recently.
        if (cf.spf?.result !== 'pass' || !cf.spf.domain || orgDomain(cf.spf.domain) !== orgDomain(from.domain)) return { outcome: 'NOT_ADDRESSED', sender, checks, reason: 'spf_not_aligned', signed };
        const sentAt = aligned.some((d) => d.h.includes('date')) ? Date.parse(allHeaders(msg, 'date').at(-1)?.value.trim() ?? '') : NaN;
        const age = (ctx.now ?? new Date()).getTime() - sentAt;
        if (!(age <= UNSIGNED_TO_MAX_AGE_MS && age >= -CLOCK_SKEW_MS)) return { outcome: 'NOT_ADDRESSED', sender, checks, reason: 'stale', signed };
      }
      return { outcome: 'FILE', mode: 'MANUAL', sender, checks, signed, ...(covered.length ? {} : { toUnsigned: true }) };
    }
    // Not a sender: it may still be a Gmail auto-forward of a shop's mail (the shop's DMARC passes too). Fall through.
  }

  // 3. Gmail automatic forward.
  const fwd = gmailForwarder(envelope.from);
  if (fwd) {
    if (!ctx.autoForward) return { outcome: 'AUTO_UNATTRIBUTABLE', reason: 'auto_forward_off', checks };
    if (fwd.forwardedTo !== RECEIPTS_ADDRESS) return { outcome: 'REFUSED', reason: 'caf_target_mismatch', checks };
    if (cf.spf?.result !== 'pass' || cf.spf.domain !== fwd.domain) return { outcome: 'SPOOFED', reason: 'caf_spf', checks };
    if (arc.result !== 'pass' || arc.latestSealer !== 'google.com') return { outcome: 'SPOOFED', reason: 'caf_arc', checks };
    const sender = await ctx.liveSender(senderEmailKey(fwd.user), fwd.user);
    if (!sender) return { outcome: 'UNKNOWN_SENDER', reason: 'caf_unknown', checks };
    return { outcome: 'FILE', mode: 'AUTO', sender, checks };
  }

  // 4. Outlook "Redirect" (SRS envelope, unsigned loop header) and other forwarders with no signed identity.
  if (firstHeader(msg, 'x-ms-exchange-inbox-rules-loop') || /^bounces\+srs=/i.test(envelope.from)) {
    return { outcome: 'AUTO_UNATTRIBUTABLE', reason: 'unsigned_forwarder', checks };
  }
  return dmarcPass ? { outcome: 'UNKNOWN_SENDER', reason: 'unknown_sender', checks } : { outcome: 'SPOOFED', reason: 'dmarc', checks };
}
