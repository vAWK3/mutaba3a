import { describe, expect, it } from 'vitest';
import { PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import { CURRENT_PARTNER_TERMS, partnerTermsAccepted } from '../partners/terms.js';
import { ADMIN, get, harness, operator, passwordSignIn, person, post, read, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-585 (epic MUT-579): partner terms. A partner sees the terms state until he accepts; the link appears only after;
 * acceptance is idempotent and records evidence; a new version asks again; the operator's account view shows the date.
 */
const ON: PartnerProgramConfig = { on: true, attributeProvisioned: true, attributePilot: true };

async function newPartner(h: Harness) {
  const p = await person(h);
  expect((await h.app.request(`/admin/v1/users/${p.id}/features/partner_program`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  return { ...p, token: await passwordSignIn(h, p.email, p.password) };
}
const accept = (h: Harness, token: string, body: unknown = { termsVersion: CURRENT_PARTNER_TERMS.version, locale: 'ar' }) => post(h, '/v1/partner/terms', token, body);

describe('MUT-585 partner terms', () => {
  it('without acceptance: termsAccepted false, the version, counts, and no link (none is made)', async () => {
    const h = harness({ partnerProgram: ON });
    const p = await newPartner(h);
    const view = await read(await get(h, '/v1/partner', p.token));
    expect(view).toEqual({ termsAccepted: false, termsVersion: CURRENT_PARTNER_TERMS.version, counts: { signedUp: 0, paying: 0, expired: 0, void: 0 } });
    expect(await h.store.partners.activeLinkOf(p.id)).toBeNull();
  });

  it('accepting shows the link; accepting twice is the same answer and one row', async () => {
    const h = harness({ partnerProgram: ON });
    const p = await newPartner(h);
    const first = await accept(h, p.token, { termsVersion: CURRENT_PARTNER_TERMS.version, locale: 'en', clientRelease: 'web-v0.7.0' });
    expect(first.status).toBe(200);
    expect(await read(first)).toEqual({ termsVersion: CURRENT_PARTNER_TERMS.version });
    expect((await accept(h, p.token)).status).toBe(200);
    const view = await read(await get(h, '/v1/partner', p.token));
    expect(view).toMatchObject({ termsAccepted: true, link: { code: expect.any(String) } });
    expect(await h.store.partners.latestTerms(p.id)).toMatchObject({ termsVersion: CURRENT_PARTNER_TERMS.version });
    expect(await h.store.partners.acceptTerms({ userId: p.id, termsVersion: CURRENT_PARTNER_TERMS.version, locale: 'ar', textSha256: 'x'.repeat(64), clientRelease: null, at: new Date() })).toEqual({ created: false });
  });

  it('refuses another version with TERMS_VERSION_STALE naming the current one', async () => {
    const h = harness({ partnerProgram: ON });
    const p = await newPartner(h);
    const res = await accept(h, p.token, { termsVersion: '2020-01-01' });
    expect(res.status).toBe(409);
    expect(await read(res)).toMatchObject({ error: { code: 'TERMS_VERSION_STALE', details: { current: CURRENT_PARTNER_TERMS.version } } });
  });

  it('a newer version makes termsAccepted false again (the rule)', () => {
    expect(partnerTermsAccepted('2026-12-02', '2026-12-02')).toBe(true);
    expect(partnerTermsAccepted('2026-12-02', '2027-02-01')).toBe(false);
    expect(partnerTermsAccepted(null, '2026-12-02')).toBe(false);
  });

  it('answers 404 to a non-partner and while the program is off', async () => {
    const h = harness({ partnerProgram: ON });
    const q = await person(h);
    expect((await accept(h, await passwordSignIn(h, q.email, q.password))).status).toBe(404);
    const off = harness({ partnerProgram: PARTNER_PROGRAM_OFF });
    const r = await newPartner(off);
    expect((await accept(off, r.token)).status).toBe(404);
  });

  it('the operator’s account view shows the accepted version and date, and whether it is current', async () => {
    const h = harness({ partnerProgram: ON });
    const p = await newPartner(h);
    const op = await operator(h);
    expect((await read(await get(h, `/v1/operator/accounts/${p.id}/partner`, op.token))).partner.terms).toBeNull();
    await accept(h, p.token);
    const terms = (await read(await get(h, `/v1/operator/accounts/${p.id}/partner`, op.token))).partner.terms;
    expect(terms).toMatchObject({ version: CURRENT_PARTNER_TERMS.version, current: true, acceptedAt: expect.any(String) });
  });
});
