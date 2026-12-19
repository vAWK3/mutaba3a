import { describe, expect, it } from 'vitest';
import { delegatedHarness } from './helpers/delegated.js';
import { json, person, read } from './helpers/oauth-agent.js';

/** MUT-2244: a common password is refused with its own reason, not the generic schema list; too short stays the plain issues list. */
describe('a common password on set or change', () => {
  it('answers 422 VALIDATION_FAILED with details.reason PASSWORD_COMMON and the field', async () => {
    const h = await delegatedHarness();
    const p = await person(h, { flag: false });
    const res = await h.app.request('/v1/me/password', json({ currentPassword: p.password, newPassword: 'Password1234' }, p.cookie));
    expect(res.status).toBe(422);
    const body = await read(res);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details).toMatchObject({ reason: 'PASSWORD_COMMON', fields: ['newPassword'] });
  });

  it('a too-short password keeps the validator issues, with no reason', async () => {
    const h = await delegatedHarness();
    const p = await person(h, { flag: false });
    const res = await h.app.request('/v1/me/password', json({ currentPassword: p.password, newPassword: 'short' }, p.cookie));
    expect(res.status).toBe(422);
    const body = await read(res);
    expect(Array.isArray(body.error.details)).toBe(true);
  });

  it('a short common password is just too short (the length rule is the first thing to fix)', async () => {
    const h = await delegatedHarness();
    const p = await person(h, { flag: false });
    const res = await h.app.request('/v1/me/password', json({ currentPassword: p.password, newPassword: '1234' }, p.cookie));
    expect((await read(res)).error.details).not.toHaveProperty('reason');
  });
});
