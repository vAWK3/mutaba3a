import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS } from '../legal.js';
import type { PartnerProgramConfig } from '../partners/program.js';
import { anonymousClientIdOf } from '../partners/report.js';
import { CURRENT_PARTNER_TERMS } from '../partners/terms.js';
import { ADMIN, get, harness, json, operator, PASSWORD, passwordSignIn, person, post, read, SAME_ORIGIN, type Harness } from './helpers/operator-harness.js';
import { setupTokenOf } from './helpers/provision.js';
import { makePartnerTermsFinal } from './helpers/partner-terms.js';

/**
 * MUT-581 (ADR-375, AC5–AC7, AC10): the operator's partner report, its per-partner referrals and the CSV export.
 * Operators only (404 for anyone else), dark with PARTNER_PROGRAM, clients by anonymous id, the export audited.
 */
const ON: PartnerProgramConfig = { on: true, attributeProvisioned: true, attributePilot: true };
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
let seq = 0;

async function partner(h: Harness) {
  const p = await person(h);
  await h.app.request(`/admin/v1/users/${p.id}/features/partner_program`, { method: 'PUT', headers: ADMIN });
  const token = await passwordSignIn(h, p.email, p.password);
  await makePartnerTermsFinal(h.store);
  expect((await post(h, '/v1/partner/terms', token, { termsVersion: CURRENT_PARTNER_TERMS.version, locale: 'en' })).status).toBe(200);
  const { link } = await read(await get(h, '/v1/partner', token));
  return { ...p, code: link.code as string };
}

async function referred(h: Harness, code: string) {
  const email = `client${++seq}@business.example`;
  await h.app.request('/v1/signups', json({ email, locale: 'en', turnstileToken: 'ok', partnerCode: code }, SAME_ORIGIN));
  const link = h.outbox.list({ to: email }).at(-1)!.text.match(/http:\/\/localhost\/setup#[A-Za-z0-9_-]{43}/)![0];
  await h.app.request('/v1/account-setup', json({ token: setupTokenOf(link), password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, SAME_ORIGIN));
  return (await h.store.users.findByEmail(email))!;
}

async function setup() {
  const h = harness({ partnerProgram: ON, openSignup: true });
  const p = await partner(h);
  const client = await referred(h, p.code);
  await h.store.billingInvoices.recordPaid({ provider: 'stripe', providerInvoiceId: 'in_1', userId: client.id, subscriptionId: null, amountNet: 3900, tax: 702, currency: 'ILS', interval: 'month', paidAt: h.clock.now, payerCustomerId: null, cardFingerprint: null, providerChargeId: null, providerPaymentIntentId: null });
  const op = await operator(h);
  return { h, p, client, op };
}

const day = (d: Date) => d.toISOString().slice(0, 10);

describe('MUT-581 the partner report (AC5)', () => {
  it('one row per partner with source counts and revenue; the totals; the organic baseline', async () => {
    const { h, p, op } = await setup();
    const res = await get(h, `/v1/operator/partners?from=${day(h.clock.now)}&to=${day(h.clock.now)}`, op.token);
    expect(res.status).toBe(200);
    const report = await read(res);
    expect(report.partners).toHaveLength(1);
    expect(report.partners[0]).toMatchObject({
      partnerUserId: p.id,
      partnerEmail: p.email,
      signedUp: 1,
      everPaid: 1,
      payingNow: 0,
      conversionPct: 100,
      revenue: [{ currency: 'ILS', amount: 3900 }],
      bySource: { PARTNER_LINK: 1, PROVISIONED: 0, PILOT: 0, OPERATOR: 0 },
      void: 0,
    });
    expect(report.partners[0]).not.toHaveProperty('partnerKey');
    expect(report.totals).toMatchObject({ signedUp: 1, everPaid: 1 });
    // The partner, the operator and everyone else made today with no referral.
    expect(report.organic.signedUp).toBeGreaterThanOrEqual(2);
  });

  it('MUT-1020: a source filter keeps only that source; an unknown one is a 422', async () => {
    const { h, p, op } = await setup();
    const range = `from=${day(h.clock.now)}&to=${day(h.clock.now)}`;
    const link = await read(await get(h, `/v1/operator/partners?${range}&source=PARTNER_LINK`, op.token));
    expect(link.partners[0]).toMatchObject({ partnerUserId: p.id, signedUp: 1 });
    expect(link.totals.signedUp).toBe(1);
    const pilot = await read(await get(h, `/v1/operator/partners?${range}&source=PILOT`, op.token));
    expect(pilot.partners).toEqual([]);
    expect(pilot.totals.signedUp).toBe(0);
    expect(pilot.organic.signedUp).toBeGreaterThanOrEqual(2);
    const none = await read(await get(h, `/v1/operator/partners/${p.id}/referrals?${range}&source=OPERATOR`, op.token));
    expect(none.referrals).toEqual([]);
    const csv = await (await get(h, `/v1/operator/partners/export.csv?${range}&source=OPERATOR`, op.token)).text();
    expect(csv.replace(/^\uFEFF/, '').trim().split('\r\n')).toHaveLength(1);
    expect((await get(h, `/v1/operator/partners?${range}&source=NOPE`, op.token)).status).toBe(422);
  });

  it('defaults to the year up to today, and refuses a range that ends before it begins', async () => {
    const { h, op } = await setup();
    expect((await read(await get(h, '/v1/operator/partners', op.token))).to).toBe(day(h.clock.now));
    expect((await get(h, '/v1/operator/partners?from=2026-12-31&to=2026-01-01', op.token)).status).toBe(422);
    expect((await get(h, '/v1/operator/partners?from=yesterday', op.token)).status).toBe(422);
  });
});

describe('MUT-581 one partner’s referrals (AC6)', () => {
  it('lists source, status, milestones and flags; the client appears only as an anonymous id', async () => {
    const { h, p, client, op } = await setup();
    const res = await get(h, `/v1/operator/partners/${p.id}/referrals?from=${day(h.clock.now)}&to=${day(h.clock.now)}`, op.token);
    expect(res.status).toBe(200);
    const body = await read(res);
    // One payment and no subscription: churned when paid (a one-off), so never retained.
    expect(body.referrals).toEqual([
      expect.objectContaining({ clientId: anonymousClientIdOf(PEPPER, client.id), source: 'PARTNER_LINK', status: 'SIGNED_UP', firstPaidAt: h.clock.now.toISOString(), retained30: false, churnedAt: h.clock.now.toISOString(), refunded: false, revenue: [{ currency: 'ILS', amount: 3900 }], flags: { sameCard: false, memberOverlap: false, burst: false, partnerPays: false } }),
    ]);
    const text = JSON.stringify(body);
    expect(text).not.toContain(client.email);
    expect(text).not.toContain(client.id);
  });
});

describe('MUT-581 the CSV export (AC7)', () => {
  it('no name or address column, an anonymous client id, audited on the operator’s profile', async () => {
    const { h, client, op } = await setup();
    const res = await get(h, `/v1/operator/partners/export.csv?from=${day(h.clock.now)}&to=${day(h.clock.now)}`, op.token);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const csv = await res.text();
    const [header, row] = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(header).not.toMatch(/name|email|address/);
    expect(row).toContain(anonymousClientIdOf(PEPPER, client.id));
    expect(csv).not.toContain(client.email);
    const [membership] = await h.store.memberships.listByUser(op.id);
    const actions = (await h.store.audit.list(membership!.organizationId, {}, { limit: 50, cursor: null })).items.map((e) => e.action);
    expect(actions).toContain('partner_report.exported');
  });

  it('needs a fresh passkey step-up (the data leaves the system)', async () => {
    const { h, op } = await setup();
    const stale = await passwordSignIn(h, op.email, op.password);
    expect((await get(h, '/v1/operator/partners/export.csv', stale)).status).toBe(403);
  });
});

describe('MUT-581 operators only (AC10)', () => {
  it('anyone else gets 404, and so does everyone while PARTNER_PROGRAM is off', async () => {
    const { h, p } = await setup();
    const token = await passwordSignIn(h, p.email, p.password);
    for (const path of ['/v1/operator/partners', `/v1/operator/partners/${p.id}/referrals`, '/v1/operator/partners/export.csv']) expect((await get(h, path, token)).status).toBe(404);
    const off = harness({ partnerProgram: { ...ON, on: false } });
    const op = await operator(off);
    expect((await get(off, '/v1/operator/partners', op.token)).status).toBe(404);
  });
});
