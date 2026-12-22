import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { accountantHarness, person, read } from './helpers/accountants.js';

/**
 * MUT-2314 (epic MUT-2310, ADR-724): the ONE_PROFILE flag names `one_profile` in /v1/me features, so the phone keeps one
 * app-wide current profile. Off (the default) leaves the features list as it was and the phone keeps ADR-487's per-page
 * profiles. A flag only: no route, no field.
 */
const features = async (on: boolean) => {
  const h = accountantHarness(on ? { oneProfile: true } : {});
  const me = await person(h);
  return (await read(await h.app.request('/v1/me', { headers: me.auth }))).user.features as string[];
};

describe('the ONE_PROFILE flag (MUT-2314)', () => {
  it('on: /v1/me names one_profile', async () => {
    expect(await features(true)).toContain('one_profile');
  });

  it('off: /v1/me has no one_profile and the list is otherwise the same', async () => {
    const off = await features(false);
    expect(off).not.toContain('one_profile');
    expect((await features(true)).filter((f) => f !== 'one_profile')).toEqual(off);
  });

  it('config: false unless ONE_PROFILE=true', () => {
    const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db', MUTABA3A_ADMIN_TOKEN: 'x'.repeat(32), API_KEY_ENVIRONMENT: 'test', SESSION_TOKEN_PEPPER: 's'.repeat(32) };
    expect(loadConfig(base).ONE_PROFILE).toBe(false);
    expect(loadConfig({ ...base, ONE_PROFILE: 'false' }).ONE_PROFILE).toBe(false);
    expect(loadConfig({ ...base, ONE_PROFILE: 'true' }).ONE_PROFILE).toBe(true);
  });
});
