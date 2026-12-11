import { describe, expect, it } from 'vitest';
import legacyNoindex, { config, isNetlifyHost } from '../../netlify/edge-functions/legacy-noindex';
import hosts from '../../config/hosts.json';

const page = () => new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } });

/** MUT-1043: the old Netlify host serves no indexable pages; the apex is untouched. */
describe('legacy-noindex edge function', () => {
  it('marks every page on the legacy landing host noindex', async () => {
    const response = await legacyNoindex(new Request(`${hosts.production.legacy.landing}/privacy`), { next: async () => page() });
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html');
    expect(await response.text()).toBe('<!doctype html>');
  });

  it('leaves the apex alone', async () => {
    const response = await legacyNoindex(new Request(`https://${hosts.production.domain}/`), { next: async () => page() });
    expect(response.headers.get('X-Robots-Tag')).toBeNull();
  });

  it('keeps a 404 a 404', async () => {
    const response = await legacyNoindex(new Request(`${hosts.production.legacy.landing}/nope`), {
      next: async () => new Response('missing', { status: 404 }),
    });
    expect(response.status).toBe(404);
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
  });

  it('knows the legacy landing host is a Netlify host, and the apex is not', () => {
    expect(isNetlifyHost(hosts.production.legacy.landing)).toBe(true);
    expect(isNetlifyHost(`https://${hosts.production.domain}`)).toBe(false);
  });

  it('runs on every page path but the hashed assets', () => {
    expect(config).toEqual({ path: '/*', excludedPath: ['/assets/*'] });
  });
});
