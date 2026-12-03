// MUT-1068 spike: the Cloudflare Email Worker MUT-1073 deploys (sketch, not run here: no wrangler, no deploy).
// Route: Email Routing rule `receipts@mtb3a.com` → this Worker; catch-all → drop.
// It never parses or stores mail. It streams the raw MIME to the API and signs the envelope, not the body
// (hashing 25 MiB would bust the Free plan's 10 ms CPU budget; TLS carries the body's integrity, the API checks
// the size it read against the signed size).
// Bindings: env.API_URL (plain), env.INBOUND_HMAC_SECRET (secret; same value in GCP Secret Manager).

const MAX = 25 * 1024 * 1024;

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async email(message, env) {
    if (message.rawSize > MAX) return message.setReject('552 5.3.4 Message too big');
    const env_ = {
      ts: String(Date.now()),
      from: message.from, // envelope MAIL FROM: Gmail's +caf_ forwarder identity lives here
      to: message.to,
      size: String(message.rawSize),
      messageIdHash: await sha256hex(message.headers.get('message-id') ?? ''),
    };
    const sig = await hmac(env.INBOUND_HMAC_SECRET, [env_.ts, env_.from, env_.to, env_.size, env_.messageIdHash].join('\n'));
    const res = await fetch(`${env.API_URL}/v1/email/inbound`, {
      method: 'POST',
      body: message.raw, // streamed, single-use
      headers: {
        'content-type': 'message/rfc822',
        'x-mtb3a-ts': env_.ts,
        'x-mtb3a-envelope-from': env_.from,
        'x-mtb3a-envelope-to': env_.to,
        'x-mtb3a-size': env_.size,
        'x-mtb3a-mid': env_.messageIdHash,
        'x-mtb3a-signature': sig,
      },
    });
    // 2xx: accepted (the API answers 202 before any work, the work runs in a Cloud Task).
    // 4xx from the API means "never retry" (bad signature, too big): accept and drop, so no bounce to a forged sender.
    // 5xx/timeout: throw, so Cloudflare answers the sending MTA with a temporary failure and it retries
    // (to confirm in the live test: the docs don't state the SMTP code for an uncaught exception).
    if (res.status >= 500) throw new Error(`api ${res.status}`);
  },
};
