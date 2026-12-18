import { describe, expect, it } from 'vitest';
import { fetchBinary, TooManyRedirectsError } from '../http.js';

const LIMITS = { timeoutMs: 1000, maxBytes: 1024, what: 'test' };
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

describe('fetchBinary redirects (MUT-2244)', () => {
  it('follows up to three redirects, relative or absolute', async () => {
    const seen: string[] = [];
    const fetcher = (async (url: string) => {
      seen.push(url);
      if (seen.length === 1) return redirect('/b');
      if (seen.length === 2) return redirect('https://ca.example/c');
      if (seen.length === 3) return redirect('/d');
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'application/pkix-cert' } });
    }) as unknown as typeof fetch;
    const reply = await fetchBinary('https://ca.example/a', { method: 'GET' }, LIMITS, fetcher);
    expect(reply).toMatchObject({ status: 200, contentType: 'application/pkix-cert' });
    expect([...reply.body]).toEqual([1, 2, 3]);
    expect(seen).toEqual(['https://ca.example/a', 'https://ca.example/b', 'https://ca.example/c', 'https://ca.example/d']);
  });

  it('refuses a fourth redirect and a redirect to another scheme', async () => {
    const loop = (async () => redirect('/again')) as unknown as typeof fetch;
    await expect(fetchBinary('https://ca.example/a', { method: 'GET' }, LIMITS, loop)).rejects.toBeInstanceOf(TooManyRedirectsError);
    const file = (async () => redirect('file:///etc/passwd')) as unknown as typeof fetch;
    await expect(fetchBinary('https://ca.example/a', { method: 'GET' }, LIMITS, file)).rejects.toBeInstanceOf(TooManyRedirectsError);
  });
});
