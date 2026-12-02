import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS } from '../legal.js';
import { CURRENT_PARTNER_TERMS } from '../partners/terms.js';
import { PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import { ADMIN, get, harness, json, PASSWORD, passwordSignIn, person, post, read, SAME_ORIGIN, type Harness } from './helpers/operator-harness.js';
import { setupTokenOf } from './helpers/provision.js';
import { makePartnerTermsFinal } from './helpers/partner-terms.js';

/**
 * MUT-582 (epic MUT-579): the sign-up redeem says `referred` so the client can count the sign-up without ever
 * learning the partner. True for a partner's referral, false for an organic sign-up or a VOID one, absent while the
 * program is off.
 */
const ON: PartnerProgramConfig = { on: true, attributeProvisioned: true, attributePilot: true };
let seq = 0;
const client = (domain = 'business.example') => `referred${++seq}@${domain}`;

async function partnerCode(h: Harness) {
  const p = await person(h);
  expect((await h.app.request(`/admin/v1/users/${p.id}/features/partner_program`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const token = await passwordSignIn(h, p.email, p.password);
  await makePartnerTermsFinal(h.store);
  expect((await post(h, '/v1/partner/terms', token, { termsVersion: CURRENT_PARTNER_TERMS.version })).status).toBe(200);
  const view = await read(await get(h, '/v1/partner', token));
  return { email: p.email, code: view.link?.code as string };
}

async function redeemBody(h: Harness, email: string, partnerCode?: string) {
  const asked = await h.app.request('/v1/signups', json({ email, locale: 'en', turnstileToken: 'ok', ...(partnerCode ? { partnerCode } : {}) }, SAME_ORIGIN));
  expect(asked.status).toBe(202);
  const link = h.outbox.list({ to: email }).at(-1)?.text.match(/http:\/\/localhost\/setup#[A-Za-z0-9_-]{43}/)?.[0];
  const res = await h.app.request('/v1/account-setup', json({ token: setupTokenOf(link!), password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, SAME_ORIGIN));
  expect(res.status).toBe(200);
  return read(res);
}

describe('MUT-582 sign-up redeem says referred', () => {
  it('true through a partner link; false without one; false for a colleague (VOID)', async () => {
    const h = harness({ partnerProgram: ON, openSignup: true });
    const p = await partnerCode(h);
    expect(await redeemBody(h, client(), p.code)).toMatchObject({ status: 'ACTIVE', referred: true });
    expect(await redeemBody(h, client())).toMatchObject({ referred: false });
    const domain = p.email.split('@')[1]!;
    expect(await redeemBody(h, client(domain), p.code)).toMatchObject({ referred: false });
  });

  it('never carries the partner or the code', async () => {
    const h = harness({ partnerProgram: ON, openSignup: true });
    const p = await partnerCode(h);
    const body = await redeemBody(h, client(), p.code);
    expect(Object.keys(body).sort()).toEqual(['email', 'referred', 'status']);
  });

  it('is absent while the program is off', async () => {
    const h = harness({ partnerProgram: PARTNER_PROGRAM_OFF, openSignup: true });
    const body = await redeemBody(h, client());
    expect(body).not.toHaveProperty('referred');
  });
});
