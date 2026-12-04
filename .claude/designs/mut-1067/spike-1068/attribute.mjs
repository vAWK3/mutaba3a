// MUT-1068 spike: the D3 "who sent it" rules, as proposed in spike-1068.md §4.
import { splitMessage, unfold, firstHeader, allHeaders, verifyDkim, verifyArc, dmarc, cloudflareVerdict, fromAddress, orgDomain } from './mail.mjs';

export const RECEIPTS_ADDRESS = 'receipts@inbox.mtb3a.com'; // MUT-1257
const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

export function normaliseAddress(addr) {
  let [local, domain] = addr.toLowerCase().trim().split('@');
  if (GMAIL_DOMAINS.has(domain)) { local = local.split('+')[0].replace(/\./g, ''); domain = 'gmail.com'; }
  return `${local}@${domain}`;
}

// Gmail's auto-forward envelope: <user>+caf_=<to-local>=<to-domain>@<user-domain>
export function gmailForwarder(envelopeFrom) {
  const m = /^(.+?)\+caf_=([^=@]+)=([^=@]+)@([^@]+)$/i.exec(envelopeFrom || '');
  if (!m) return null;
  return { user: `${m[1]}@${m[4]}`.toLowerCase(), forwardedTo: `${m[2]}@${m[3]}`.toLowerCase(), domain: m[4].toLowerCase() };
}

// Gmail's forwarding confirmation. Language-independent signals only: sender, DKIM, the (#code) in the subject,
// the requesting address in the subject, and the mail-settings.google.com/mail/vf- link in the body.
export function parseGmailConfirmation(msg) {
  const subject = unfold(firstHeader(msg, 'subject')?.value || '');
  const code = /\(#(\d{6,12})\)/.exec(subject)?.[1];
  const requester = /([^\s<>()"']+@[^\s<>()"']+)\s*$/.exec(subject)?.[1];
  const body = msg.body.replace(/=\r\n/g, ''); // soft line breaks if quoted-printable
  const url = /https:\/\/mail-settings\.google\.com\/mail\/vf-[^\s"'<>]+/.exec(body)?.[0];
  return code && requester ? { code, requester: requester.toLowerCase(), url } : null;
}

/**
 * @param raw the .eml as received by the Worker (Cloudflare's Authentication-Results already prepended)
 * @param envelope { from, to } from the Worker (message.from / message.to), HMAC-signed by the Worker
 * @param ctx { resolveTxt, isVerifiedSender(addr) }
 */
export async function attribute(raw, envelope, ctx) {
  const msg = splitMessage(raw);
  const cf = cloudflareVerdict(msg);
  if (!cf) return { outcome: 'REFUSED', reason: 'no Cloudflare verdict' };
  if (envelope.to?.toLowerCase() !== RECEIPTS_ADDRESS) return { outcome: 'REFUSED', reason: 'not our address' };
  const dkim = await verifyDkim(msg, ctx.resolveTxt);
  const arc = await verifyArc(msg, ctx.resolveTxt);
  const dm = await dmarc(msg, dkim, cf.spf, ctx.resolveTxt);
  const checks = { cf, dkim: dkim.map((d) => `${d.result}:${d.d}`), arc: arc.result, arcSealer: arc.latestSealer, dmarc: dm.result };
  // Our own DMARC and Cloudflare's must agree on a pass; a disagreement refuses (and is logged for review).
  const dmarcPass = dm.result === 'pass' && cf.dmarc === 'pass';
  const from = fromAddress(msg);

  // 1. Gmail's forwarding confirmation (MUT-1088)
  if (from.address === 'forwarding-noreply@google.com') {
    const googleSigned = dkim.some((d) => d.result === 'pass' && d.d === 'google.com');
    if (!googleSigned || !dmarcPass) return { outcome: 'DROP', reason: 'confirmation not signed by google.com', checks };
    const conf = parseGmailConfirmation(msg);
    if (!conf) return { outcome: 'DROP', reason: 'confirmation unreadable', checks };
    const sender = normaliseAddress(conf.requester);
    if (!ctx.isVerifiedSender(sender)) return { outcome: 'DROP', reason: 'confirmation for an unknown address', checks };
    return { outcome: 'GMAIL_CONFIRMATION', sender, code: conf.code, url: conf.url, checks };
  }

  // 2. Manual forward (and Outlook rules set to "Forward", which send a new message From the person)
  if (dmarcPass && !from.error) {
    const sender = normaliseAddress(from.address);
    // The person addressed it to us, under the aligned signature: stops a recipient of any DKIM-signed mail
    // the person once sent from re-sending ("bouncing") it into their books.
    const signedToUs = dkim.some((d) => d.result === 'pass' && orgDomain(d.d) === orgDomain(from.domain) && (d.h.includes('to') || d.h.includes('cc')))
      && ['to', 'cc'].some((k) => allHeaders(msg, k).some((h) => h.value.toLowerCase().includes(RECEIPTS_ADDRESS)));
    if (ctx.isVerifiedSender(sender) && signedToUs) return { outcome: 'FILE', mode: 'MANUAL', sender, checks };
    if (ctx.isVerifiedSender(sender)) return { outcome: 'DROP', reason: 'verified From, but not addressed to us under its signature', checks };
    // Not the person: it may still be a Gmail auto-forward of a shop's mail (the shop's DMARC passes too). Fall through.
  }

  // 3. Gmail auto-forward (filter or "forward a copy of all mail")
  const fwd = gmailForwarder(envelope.from);
  if (fwd) {
    if (fwd.forwardedTo !== RECEIPTS_ADDRESS) return { outcome: 'DROP', reason: 'caf_ target mismatch', checks };
    if (cf.spf?.result !== 'pass' || cf.spf.domain !== fwd.domain) return { outcome: 'DROP', reason: 'envelope SPF not pass for the forwarder domain', checks };
    if (arc.result !== 'pass' || arc.latestSealer !== 'google.com') return { outcome: 'DROP', reason: 'no valid google.com ARC seal', checks };
    const sender = normaliseAddress(fwd.user);
    if (!ctx.isVerifiedSender(sender)) return { outcome: 'DROP', reason: 'unknown sender (auto)', checks };
    return { outcome: 'FILE', mode: 'AUTO', sender, checks };
  }

  // 4. Outlook "Redirect" and every other auto-forward: no forwarder identity we can trust (spike §4.3).
  if (firstHeader(msg, 'x-ms-exchange-inbox-rules-loop') || /^bounces\+srs=/i.test(envelope.from || '')) {
    return { outcome: 'DROP', reason: 'auto-forward without a trustworthy forwarder identity (Outlook redirect)', checks };
  }
  return { outcome: 'DROP', reason: dmarcPass ? 'unknown sender' : 'spoofed or unauthenticated From', checks };
}
