import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { accountantHarness, person, read } from './helpers/accountants.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';

/**
 * MUT-2510 (epic MUT-2509, ADR-759): the PHONE_NAV flag names `phone_nav` in /v1/me features, so the phone shows its two
 * bars. Off (the default) leaves the features list as it was. A flag only: no route, no field.
 */
const features = async (on: boolean) => {
  const h = accountantHarness(on ? { phoneNav: true } : {});
  const me = await person(h);
  return (await read(await h.app.request('/v1/me', { headers: me.auth }))).user.features as string[];
};

describe('the PHONE_NAV flag (MUT-2510)', () => {
  it('on: /v1/me names phone_nav', async () => {
    expect(await features(true)).toContain('phone_nav');
  });

  it('off: /v1/me has no phone_nav and the list is otherwise the same', async () => {
    const off = await features(false);
    expect(off).not.toContain('phone_nav');
    expect((await features(true)).filter((f) => f !== 'phone_nav')).toEqual(off);
  });

  it('on: a delegated Me (Malafat acting as the person) never carries it', async () => {
    const h = await delegatedHarness({ app: { phoneNav: true } });
    const firm = await malafatFirm(h);
    const p = await lawyer(h, firm);
    expect((await read(await h.app.request('/v1/me', { headers: p.cookie }))).user.features).toContain('phone_nav');
    const conn = await connectDelegated(h, p, firm);
    const res = await h.app.request('/v1/me', { headers: { authorization: conn.headers().authorization! } });
    expect(res.status).toBe(200);
    expect((await read(res)).user.features).not.toContain('phone_nav');
  });

  it('config: false unless PHONE_NAV=true', () => {
    const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db', MUTABA3A_ADMIN_TOKEN: 'x'.repeat(32), API_KEY_ENVIRONMENT: 'test', SESSION_TOKEN_PEPPER: 's'.repeat(32) };
    expect(loadConfig(base).PHONE_NAV).toBe(false);
    expect(loadConfig({ ...base, PHONE_NAV: 'false' }).PHONE_NAV).toBe(false);
    expect(loadConfig({ ...base, PHONE_NAV: 'true' }).PHONE_NAV).toBe(true);
  });
});
