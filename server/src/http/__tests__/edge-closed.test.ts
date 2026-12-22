import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { FRONT_DOOR_HEADER } from '../../auth/sessions.js';
import { ApiError } from '../../errors.js';
import { edgeClosedPaths, isClosedToPublic } from '../edge-closed.js';

/** MUT-2233 (epic MUT-2232): /admin, /jobs and /openapi.json are 404 for a request that came through the front door. */
const TOKEN = 't'.repeat(48);

function app(token: string | undefined) {
  const a = new Hono();
  a.onError((err, c) => (err instanceof ApiError ? c.json(err.toEnvelope('req'), err.status) : c.json({}, 500)));
  a.use('*', edgeClosedPaths(token));
  a.all('*', (c) => c.text('reached'));
  return a;
}

describe('isClosedToPublic', () => {
  it.each(['/admin', '/admin/v1/organizations', '/jobs/v1/receipts/read', '/openapi.json', '/openapi.json/', '/ADMIN/v1/x', '//admin/v1/x', '/%61dmin/v1/x', '/jobs/', '/%zz'])('closes %s', (p) => {
    expect(isClosedToPublic(p)).toBe(true);
  });
  it.each(['/v1/me', '/health', '/ready', '/p/abc/owed', '/administrators', '/jobsite', '/openapi.jsonx', '/oauth/token'])('leaves %s open', (p) => {
    expect(isClosedToPublic(p)).toBe(false);
  });
});

describe('edgeClosedPaths', () => {
  it('answers 404 to a closed path that came through the front door', async () => {
    for (const path of ['/admin/v1/organizations', '/jobs/v1/email/inbound', '/openapi.json']) {
      const res = await app(TOKEN).request(path, { headers: { [FRONT_DOOR_HEADER]: TOKEN } });
      expect(res.status, path).toBe(404);
    }
  });

  it('lets a direct caller (operator, Cloud Scheduler) through', async () => {
    const res = await app(TOKEN).request('/admin/v1/organizations');
    expect(res.status).toBe(200);
  });

  it('does not take a forged front-door header as proof', async () => {
    const res = await app(TOKEN).request('/jobs/v1/x', { headers: { [FRONT_DOOR_HEADER]: 'forged' } });
    expect(res.status).toBe(200);
  });

  it('leaves open paths alone through the front door', async () => {
    const res = await app(TOKEN).request('/v1/me', { headers: { [FRONT_DOOR_HEADER]: TOKEN } });
    expect(res.status).toBe(200);
  });

  it('does nothing without a front-door token configured', async () => {
    const res = await app(undefined).request('/admin/v1/x', { headers: { [FRONT_DOOR_HEADER]: TOKEN } });
    expect(res.status).toBe(200);
  });
});
