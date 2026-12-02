import { describe, expect, it } from 'vitest';
import { PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import { CURRENT_PARTNER_TERMS, partnerTermsAccepted } from '../partners/terms.js';
import { ADMIN, get, harness, json, minutes, operator, passwordSignIn, person, post, read, stepUp, withSession, type Harness } from './helpers/operator-harness.js';
import { makePartnerTermsFinal } from './helpers/partner-terms.js';
import { personalOrganizationIdOf } from '../accountants/provision.js';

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
  it('without acceptance: termsAccepted false and the version only: no link (none is made), no counts, no names (MUT-583)', async () => {
    const h = harness({ partnerProgram: ON });
    const p = await newPartner(h);
    const view = await read(await get(h, '/v1/partner', p.token));
    expect(view).toEqual({ termsAccepted: false, termsVersion: CURRENT_PARTNER_TERMS.version, acceptedTermsVersion: null, termsFinal: false });
    expect(await h.store.partners.activeLinkOf(p.id)).toBeNull();
  });

  it('accepting shows the link; accepting twice is the same answer and one row', async () => {
    const h = harness({ partnerProgram: ON });
    await makePartnerTermsFinal(h.store);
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
    await makePartnerTermsFinal(h.store);
    expect((await read(await get(h, `/v1/operator/accounts/${p.id}/partner`, op.token))).partner.terms).toBeNull();
    await accept(h, p.token);
    const terms = (await read(await get(h, `/v1/operator/accounts/${p.id}/partner`, op.token))).partner.terms;
    expect(terms).toMatchObject({ version: CURRENT_PARTNER_TERMS.version, current: true, acceptedAt: expect.any(String) });
  });

  // ---- MUT-1065: the operator makes the terms final, with no deploy -----------------------------------------------

  const setState = (h: Harness, token: string, state: 'FINAL' | 'DRAFT') => h.app.request('/v1/operator/partner-terms/status', json({ state }, withSession(token), 'PUT'));

  it('MUT-1065 AC2: while DRAFT, accepting answers 409 TERMS_NOT_FINAL and writes nothing; GET /v1/partner says termsFinal false', async () => {
    const h = harness({ partnerProgram: ON });
    const p = await newPartner(h);
    const res = await accept(h, p.token);
    expect(res.status).toBe(409);
    expect(await read(res)).toMatchObject({ error: { code: 'TERMS_NOT_FINAL', details: { version: CURRENT_PARTNER_TERMS.version } } });
    expect(await h.store.partners.latestTerms(p.id)).toBeNull();
    expect(await read(await get(h, '/v1/partner', p.token))).toMatchObject({ termsAccepted: false, termsFinal: false });
  });

  it('MUT-1065: the store refuses an acceptance that needs FINAL while DRAFT (the race guard), and records it once FINAL', async () => {
    const h = harness({ partnerProgram: ON });
    const p = await newPartner(h);
    const input = { userId: p.id, termsVersion: CURRENT_PARTNER_TERMS.version, locale: 'ar', textSha256: CURRENT_PARTNER_TERMS.sha256.ar, clientRelease: null, at: h.clock.now, requireFinal: true };
    expect(await h.store.partners.acceptTerms(input)).toEqual({ created: false, notFinal: true });
    await makePartnerTermsFinal(h.store);
    expect(await h.store.partners.acceptTerms(input)).toEqual({ created: true });
  });

  it('MUT-1065 AC1/AC3: the public status is DRAFT, then FINAL with finalAt once the operator marks it (any origin may read it)', async () => {
    const h = harness({ partnerProgram: ON });
    const before = await h.app.request('/v1/partner-terms');
    expect(before.status).toBe(200);
    expect(before.headers.get('access-control-allow-origin')).toBe('*');
    expect(await read(before)).toEqual({ version: CURRENT_PARTNER_TERMS.version, state: 'DRAFT', finalAt: null });
    const op = await operator(h);
    const marked = await setState(h, op.token, 'FINAL');
    expect(marked.status).toBe(200);
    expect(await read(marked)).toMatchObject({ version: CURRENT_PARTNER_TERMS.version, state: 'FINAL', finalAt: h.clock.now.toISOString(), sha256: CURRENT_PARTNER_TERMS.sha256, acceptances: 0 });
    expect(await read(await h.app.request('/v1/partner-terms'))).toEqual({ version: CURRENT_PARTNER_TERMS.version, state: 'FINAL', finalAt: h.clock.now.toISOString() });
  });

  it('MUT-1065 AC3: marking final records who, when, the version and its sha256 (status row + audit on the operator’s profile); acceptance then works', async () => {
    const h = harness({ partnerProgram: ON });
    const p = await newPartner(h);
    const op = await operator(h);
    expect((await setState(h, op.token, 'FINAL')).status).toBe(200);
    const history = await h.store.partners.termsStatusHistory(CURRENT_PARTNER_TERMS.version);
    expect(history).toEqual([expect.objectContaining({ state: 'FINAL', textSha256: { ...CURRENT_PARTNER_TERMS.sha256 }, createdBy: `operator:${op.id}`, createdAt: h.clock.now })]);
    const view = await read(await get(h, '/v1/operator/partner-terms', op.token));
    expect(view.history).toEqual([{ state: 'FINAL', sha256: { ...CURRENT_PARTNER_TERMS.sha256 }, createdBy: `operator:${op.id}`, createdAt: h.clock.now.toISOString() }]);
    const audit = await h.store.audit.listByOrganization(await personalOrganizationIdOf(h.store, op.id), 50);
    expect(audit).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'partner_terms.made_final', actorType: 'ADMIN', actorId: op.id, metadata: { termsVersion: CURRENT_PARTNER_TERMS.version, sha256: { ...CURRENT_PARTNER_TERMS.sha256 } } })]));
    expect((await accept(h, p.token)).status).toBe(200);
    expect(await read(await get(h, '/v1/partner', p.token))).toMatchObject({ termsAccepted: true, termsFinal: true });
  });

  it('MUT-1065: marking final again changes nothing (no second row)', async () => {
    const h = harness({ partnerProgram: ON });
    const op = await operator(h);
    expect((await setState(h, op.token, 'FINAL')).status).toBe(200);
    expect((await setState(h, op.token, 'FINAL')).status).toBe(200);
    expect(await h.store.partners.termsStatusHistory(CURRENT_PARTNER_TERMS.version)).toHaveLength(1);
  });

  it('MUT-1065 AC4: back to draft works (audited) while nobody accepted; refused with 409 TERMS_ACCEPTED once a partner accepted', async () => {
    const h = harness({ partnerProgram: ON });
    const op = await operator(h);
    expect((await setState(h, op.token, 'FINAL')).status).toBe(200);
    const back = await setState(h, op.token, 'DRAFT');
    expect(back.status).toBe(200);
    expect(await read(back)).toMatchObject({ state: 'DRAFT', finalAt: null });
    expect((await h.store.partners.termsStatusHistory(CURRENT_PARTNER_TERMS.version)).map((r) => r.state)).toEqual(['FINAL', 'DRAFT']);
    expect(await read(await h.app.request('/v1/partner-terms'))).toMatchObject({ state: 'DRAFT', finalAt: null });

    expect((await setState(h, op.token, 'FINAL')).status).toBe(200);
    const p = await newPartner(h);
    expect((await accept(h, p.token)).status).toBe(200);
    const refused = await setState(h, op.token, 'DRAFT');
    expect(refused.status).toBe(409);
    expect(await read(refused)).toMatchObject({ error: { code: 'CONFLICT', details: { reason: 'TERMS_ACCEPTED' } } });
    expect(await read(await get(h, '/v1/operator/partner-terms', op.token))).toMatchObject({ state: 'FINAL', acceptances: 1 });
  });

  it('MUT-1065 AC5: making the terms final never changes the pinned fingerprints', async () => {
    const h = harness({ partnerProgram: ON });
    const before = { ...CURRENT_PARTNER_TERMS.sha256 };
    const op = await operator(h);
    const view = await read(await setState(h, op.token, 'FINAL'));
    expect(view.sha256).toEqual(before);
    expect(CURRENT_PARTNER_TERMS.sha256).toEqual(before);
  });

  it('MUT-1065: a FINAL row made for other fingerprints reads as DRAFT (a text edited under the same version)', async () => {
    const h = harness({ partnerProgram: ON });
    await h.store.partners.setTermsStatus({ termsVersion: CURRENT_PARTNER_TERMS.version, state: 'FINAL', textSha256: { ar: 'a'.repeat(64), en: 'b'.repeat(64), he: 'c'.repeat(64) }, createdBy: 'test', at: h.clock.now, audit: [] });
    expect(await read(await h.app.request('/v1/partner-terms'))).toMatchObject({ state: 'DRAFT' });
    const p = await newPartner(h);
    expect((await accept(h, p.token)).status).toBe(409);
  });

  it('MUT-1065: the status write needs a fresh passkey step-up, and a non-operator gets 404', async () => {
    const h = harness({ partnerProgram: ON });
    const op = await operator(h);
    minutes(h, 11);
    const stale = await setState(h, op.token, 'FINAL');
    expect(stale.status).toBe(403);
    expect(await read(stale)).toMatchObject({ error: { code: 'RECENT_SIGN_IN_REQUIRED' } });
    expect((await stepUp(h, op.token, op.auth)).status).toBe(200);
    expect((await setState(h, op.token, 'FINAL')).status).toBe(200);
    const q = await person(h);
    const token = await passwordSignIn(h, q.email, q.password);
    expect((await setState(h, token, 'DRAFT')).status).toBe(404);
    expect((await get(h, '/v1/operator/partner-terms', token)).status).toBe(404);
  });

  it('MUT-1065: the admin twin makes the terms final with the label admin; dark while the program is off', async () => {
    const h = harness({ partnerProgram: ON });
    const res = await h.app.request('/admin/v1/partner-terms/status', json({ state: 'FINAL' }, ADMIN, 'PUT'));
    expect(res.status).toBe(200);
    expect((await h.store.partners.termsStatus(CURRENT_PARTNER_TERMS.version))?.createdBy).toBe('admin');
    const off = harness({ partnerProgram: PARTNER_PROGRAM_OFF });
    expect((await off.app.request('/admin/v1/partner-terms/status', json({ state: 'FINAL' }, ADMIN, 'PUT'))).status).toBe(404);
    // The public status still answers with the program off: DRAFT.
    expect(await read(await off.app.request('/v1/partner-terms'))).toMatchObject({ state: 'DRAFT' });
  });
});
