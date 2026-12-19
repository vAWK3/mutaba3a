import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { allowedHostsOf, hostGuard } from '../host-guard.js';

/** MUT-2243 (epic MUT-2232): a deployed server answers only to its own host names. */
const allowed = allowedHostsOf(['https://app.placeholder.example', 'https://placeholder.example', undefined]);

function app() {
  const a = new Hono();
  a.onError((err, c) => (err instanceof ApiError ? c.json(err.toEnvelope('req'), err.status) : c.json({}, 500)));
  a.use('*', hostGuard(allowed));
  a.all('*', (c) => c.text('reached'));
  return a;
}
const call = (path: string, headers: Record<string, string>) => app().request(`http://x.invalid${path}`, { headers });

describe('allowedHostsOf', () => {
  it('takes the host of each origin, port included, and skips unset ones', () => {
    expect([...allowedHostsOf(['https://a.example', 'http://localhost:8787', undefined])]).toEqual(['a.example', 'localhost:8787']);
  });
});

describe('hostGuard', () => {
  it.each(['app.placeholder.example', 'placeholder.example', 'APP.placeholder.example', 'mutaba3a-api-abc-ew.a.run.app'])('lets Host %s through', async (host) => {
    expect((await call('/v1/me', { host })).status).toBe(200);
  });

  it.each(['evil.example', 'app.placeholder.example.evil.example', 'run.app.evil.example', 'evil.example:443'])('refuses Host %s', async (host) => {
    expect((await call('/v1/me', { host })).status).toBe(404);
  });

  it('refuses a forwarded host that is not ours, even when Host is', async () => {
    const res = await call('/v1/sessions', { host: 'app.placeholder.example', 'x-forwarded-host': 'evil.example' });
    expect(res.status).toBe(404);
  });

  it('accepts a forwarded host that is ours', async () => {
    const res = await call('/v1/sessions', { host: 'app.placeholder.example', 'x-forwarded-host': 'app.placeholder.example' });
    expect(res.status).toBe(200);
  });

  it('answers the probes on any host', async () => {
    expect((await call('/health', { host: '10.0.0.1:8080' })).status).toBe(200);
    expect((await call('/ready', { host: 'evil.example' })).status).toBe(200);
  });
});
