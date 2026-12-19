/**
 * MUT-641, MUT-855: the signer's own HTTP: a time-stamp request, an OCSP request, a CRL or an issuer certificate. Each
 * reply is a signed object of a few KB (a CRL can be a few MB); it is read as it arrives and dropped past its cap,
 * chunked or not, so a wrong or hostile server can't fill memory.
 */
export interface BinaryReply {
  status: number;
  contentType: string | null;
  body: Uint8Array;
}

export type BinaryPost = (url: string, body: Uint8Array, contentType: string) => Promise<BinaryReply>;
export type BinaryGet = (url: string) => Promise<BinaryReply>;

export class ReplyTooLargeError extends Error {
  constructor(what: string) {
    super(`The ${what} reply is too large`);
    this.name = 'ReplyTooLargeError';
  }
}

/** MUT-2244: a signer URL may redirect a few times (a CA's http to https, a CDN), never more, and only to http(s). */
export const MAX_REDIRECTS = 3;

export class TooManyRedirectsError extends Error {
  constructor(what: string) {
    super(`The ${what} request was redirected too many times`);
    this.name = 'TooManyRedirectsError';
  }
}

export async function fetchBinary(url: string, init: { method: 'GET' | 'POST'; body?: Uint8Array; contentType?: string }, limits: { timeoutMs: number; maxBytes: number; what: string }, fetcher: typeof fetch = fetch): Promise<BinaryReply> {
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(limits.timeoutMs)]);
  let target = url;
  let response: Response;
  for (let hops = 0; ; hops += 1) {
    response = await fetcher(target, {
      method: init.method,
      ...(init.contentType ? { headers: { 'content-type': init.contentType } } : {}),
      ...(init.body ? { body: Buffer.from(init.body) } : {}),
      redirect: 'manual',
      signal,
    });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (!location) break;
    if (hops >= MAX_REDIRECTS) throw new TooManyRedirectsError(limits.what);
    const next = new URL(location, target);
    if (next.protocol !== 'http:' && next.protocol !== 'https:') throw new TooManyRedirectsError(limits.what);
    target = next.toString();
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > limits.maxBytes) {
      controller.abort();
      throw new ReplyTooLargeError(limits.what);
    }
    chunks.push(chunk);
  }
  return { status: response.status, contentType: response.headers.get('content-type'), body: new Uint8Array(Buffer.concat(chunks)) };
}
