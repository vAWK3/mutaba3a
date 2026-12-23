import { lookup as dnsLookup } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { BLOCKED_ADDRESS_CODE, guardedLookup, parseCimdUrl } from '../oauth/trust.js';

/**
 * MUT-1783: a POST to an address somebody else chose. https on the default port, a domain name (never an IP literal), no
 * credentials in it, and the addresses the socket really connects to are checked as public (oauth/trust.ts, so a name
 * that is re-pointed after it was registered is caught). A redirect is an answer, never followed. The body that comes back
 * is not read.
 */
export type OutboundResult = { ok: true; status: number } | { ok: false; status: number | null; reason: string };

/** Whether a URL may be registered at all; the address behind it is checked at every send. */
export const isPublicHttpsUrl = (raw: string): boolean => parseCimdUrl(raw).ok;

export interface OutboundOptions {
  /** Injected only by tests. */
  lookupFn?: typeof dnsLookup;
  requestFn?: typeof httpsRequest;
}

export function postToPublicHost(rawUrl: string, body: string, headers: Record<string, string>, timeoutMs: number, options: OutboundOptions = {}): Promise<OutboundResult> {
  const parsed = parseCimdUrl(rawUrl);
  if (!parsed.ok) return Promise.resolve({ ok: false, status: null, reason: parsed.reason });
  const { lookupFn = dnsLookup, requestFn = httpsRequest } = options;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: OutboundResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
      req.destroy();
    };
    const req = requestFn(parsed.url, { method: 'POST', lookup: guardedLookup(lookupFn) as LookupFunction, headers: { ...headers, 'content-length': Buffer.byteLength(body) } }, (res) => {
      const status = res.statusCode ?? 0;
      res.resume();
      finish(status >= 200 && status < 300 ? { ok: true, status } : { ok: false, status, reason: status >= 300 && status < 400 ? 'redirect_not_allowed' : 'refused' });
    });
    // The whole exchange, a slow handshake or a dripping answer included.
    const timer = setTimeout(() => finish({ ok: false, status: null, reason: 'timeout' }), timeoutMs);
    req.on('error', (err: NodeJS.ErrnoException) => finish({ ok: false, status: null, reason: err.code === BLOCKED_ADDRESS_CODE ? 'private_address' : 'fetch_failed' }));
    req.end(body);
  });
}
