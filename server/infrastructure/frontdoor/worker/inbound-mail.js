/**
 * MTB3A inbound mail (MUT-1073, ADR-390; spike MUT-1068 §4.4): the Cloudflare Email Worker behind the Email Routing
 * rule `receipts@mtb3a.cloud` on the receipts domain mtb3a.cloud (MUT-1257: the apex domain's mail is Microsoft 365's
 * and is never routed here). It never parses or stores mail: it streams the raw message to the API
 * and signs the envelope, not the body (hashing 25 MiB busts the Free plan's CPU budget; TLS carries the body's
 * integrity, and the API checks the size it read against the signed size).
 *
 * Signed string, "\n"-joined: ts, envelope MAIL FROM, RCPT TO, raw size, SHA-256 hex of the Message-ID header (''
 * when absent); HMAC-SHA-256 with INBOUND_HMAC_SECRET, base64url without padding. The API's side is
 * server/src/email/inbound/envelope.ts: keep the two in step.
 *
 * Answers to the sending server:
 *   - over 25 MiB: refused at SMTP (552), never sent on;
 *   - API 2xx: accepted (the API answers 202 before any work);
 *   - API 410 (MUT-1297, a copies address that takes no mail): refused at SMTP (550 5.1.1);
 *   - API other 4xx (bad signature, too large, off): accepted and dropped, so a forged sender gets no bounce;
 *   - API 5xx or no answer: thrown, so Cloudflare answers with a temporary failure and the sending server retries
 *     (the exact SMTP code is checked in the live test, spike §7).
 *
 * MUT-1297 (ADR-458 decisions 4, 5): the domain's catch-all sends to this Worker too, so it filters: only receipts@ and
 * a profile's copies address (`inv-` and 12 of [a-hj-km-np-z2-9], server/src/income-invoices/copies-address.ts) are sent
 * on; anything else is refused at SMTP (550 5.1.1) without calling the API. The API's 410 (a copies address that is
 * unknown, off or replaced) is refused the same way, so the sending system tells its user the copy was not delivered.
 *
 * Bindings (MUT-1080 deploys it; server/infrastructure/frontdoor): API_URL (plain text), INBOUND_HMAC_SECRET (secret).
 * Tested by inbound-mail.test.mjs beside it (node --test, no dependencies).
 */

export const MAX_BYTES = 25 * 1024 * 1024;

/**
 * The recipients mail is sent on for: receipts@, the copies addresses (keep in step with copies-address.ts) and, MUT-1242
 * (ADR-477), the support desk's `support@` and `reply+<32 hex>@` (keep in step with server/src/support/inbound-address.ts).
 * The API refuses the desk's two with a 410 while the desk is off.
 */
export const ACCEPTED_RECIPIENT = /^(?:receipts|support|inv-[a-hj-km-np-z2-9]{12}|reply\+[0-9a-f]{32})@mtb3a\.cloud$/;
export const NO_SUCH_ADDRESS = '550 5.1.1 This address does not accept mail';

export function acceptsRecipient(to) {
  return ACCEPTED_RECIPIENT.test(String(to ?? '').trim().toLowerCase());
}

export const HEADERS = {
  ts: 'x-mtb3a-ts',
  from: 'x-mtb3a-envelope-from',
  to: 'x-mtb3a-envelope-to',
  size: 'x-mtb3a-size',
  messageIdHash: 'x-mtb3a-mid',
  signature: 'x-mtb3a-signature',
};

const encoder = new TextEncoder();

function base64url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text))));
}

export async function sha256hex(text) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The envelope and its signature, as headers for the API. `now` and the message are injected for tests. */
export async function signedHeaders(message, secret, now = Date.now()) {
  const envelope = {
    ts: String(now),
    from: message.from ?? '',
    to: message.to ?? '',
    size: String(message.rawSize),
    messageIdHash: await sha256hex(message.headers.get('message-id') ?? ''),
  };
  const signature = await hmac(secret, [envelope.ts, envelope.from, envelope.to, envelope.size, envelope.messageIdHash].join('\n'));
  return {
    'content-type': 'message/rfc822',
    [HEADERS.ts]: envelope.ts,
    [HEADERS.from]: envelope.from,
    [HEADERS.to]: envelope.to,
    [HEADERS.size]: envelope.size,
    [HEADERS.messageIdHash]: envelope.messageIdHash,
    [HEADERS.signature]: signature,
  };
}

export async function handleEmail(message, env, fetchImpl = fetch, now = Date.now()) {
  if (!env.API_URL || !env.INBOUND_HMAC_SECRET) throw new Error('inbound mail worker is not configured');
  if (message.rawSize > MAX_BYTES) {
    message.setReject('552 5.3.4 Message too big');
    return 'rejected';
  }
  if (!acceptsRecipient(message.to)) {
    message.setReject(NO_SUCH_ADDRESS);
    return 'rejected';
  }
  const res = await fetchImpl(`${env.API_URL.replace(/\/+$/, '')}/v1/email/inbound`, {
    method: 'POST',
    body: message.raw, // a stream, read once
    headers: await signedHeaders(message, env.INBOUND_HMAC_SECRET, now),
  });
  if (res.status >= 500) throw new Error(`api ${res.status}`);
  if (res.status === 410) {
    message.setReject(NO_SUCH_ADDRESS);
    return 'rejected';
  }
  return res.status >= 400 ? 'dropped' : 'accepted';
}

export default {
  async email(message, env) {
    await handleEmail(message, env);
  },
};
