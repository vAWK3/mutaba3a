import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { ApiError } from '../errors.js';
import { logIssuingRefusals, type IssuingEvents } from '../issuing/issuing-events.js';

/** MUT-1952: every 4xx on an issuing route is logged with its code, reason and request id; nothing else of the request. */
type Logged = Parameters<IssuingEvents['requestRefused']>[0];

function appWith(logged: Logged[]) {
  const app = new Hono();
  app.use('*', async (c, next) => {
    c.set('requestId' as never, 'req-123' as never);
    await next();
  });
  app.use('/v1/issued-documents', logIssuingRefusals({ requestRefused: (e) => logged.push(e) }) as never);
  app.post('/v1/issued-documents', () => {
    throw new ApiError('VALIDATION_FAILED', 'Nour Haddad owes 500', { reason: 'ALLOCATION_REFUSED', errors: [{ text: 'Nour Haddad' }] });
  });
  app.get('/v1/issued-documents', (c) => c.json({ ok: true }));
  app.onError((err, c) => (err instanceof ApiError ? c.json(err.toEnvelope('req-123'), err.status) : c.json({}, 500)));
  return app;
}

describe('logIssuingRefusals', () => {
  it('logs the code, reason, status and request id of a 422, and no personal data', async () => {
    const logged: Logged[] = [];
    const res = await appWith(logged).request('/v1/issued-documents', { method: 'POST' });
    expect(res.status).toBe(422);
    expect(logged).toEqual([{ status: 422, code: 'VALIDATION_FAILED', reason: 'ALLOCATION_REFUSED', requestId: 'req-123', method: 'POST', route: '/v1/issued-documents' }]);
    expect(JSON.stringify(logged)).not.toContain('Nour');
  });

  it('logs nothing for a success', async () => {
    const logged: Logged[] = [];
    expect((await appWith(logged).request('/v1/issued-documents')).status).toBe(200);
    expect(logged).toEqual([]);
  });
});
