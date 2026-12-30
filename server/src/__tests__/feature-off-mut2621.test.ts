import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { offKey, type Feature } from '../features.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { receipt } from '../receipts/extract/__tests__/fixtures.js';
import { createReceiptReader } from '../receipts/reading/reader.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { LedgerStore } from '../repositories/ports.js';
import { trialPilotEndsAtOf } from '../billing/accountant-trial.js';
import { ADMIN, accountantHarness, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';
import { connect, harness as agentHarness, initialize, person as agentPerson } from './helpers/oauth-agent.js';
import { get, harness as operatorHarness, operator, passwordSignIn, person as desk, stepUp, withSession } from './helpers/operator-harness.js';
import { createLink, shareLinkHarness } from './helpers/share-links.js';

/**
 * MUT-2621: a feature turned off for one person is refused by the server, not only hidden. One case per feature that had
 * none (the MUT-2005 ones are in feature-grants-mut2005.test.ts). Each opens the door, turns it off, sees it closed and
 * opens it again, so the refusal is the off row's and nothing else's.
 */
const off = (store: Pick<LedgerStore, 'features'>, userId: string, feature: Feature) =>
  store.features.turnOff({ userId, feature: offKey(feature), by: 'operator', reason: 'Test', at: new Date(), audit: [] });
const back = (store: Pick<LedgerStore, 'features'>, userId: string, feature: Feature) => store.features.revoke({ userId, feature: offKey(feature), at: new Date(), audit: [] });
const grant = (store: Pick<LedgerStore, 'features'>, userId: string, feature: Feature) => store.features.grant({ userId, feature, grantedBy: 'test', at: new Date(), audit: [] });

const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '777777715', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

/** A business profile ready to issue, and one issue call. */
async function issuing(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.', taxId: '516123452' }, { ...on, ...idem() })));
  const issue = (currency = 'ILS') =>
    h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency, language: 'ar', customerId: customer.id, lines: [{ description: 'Website', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] }, { ...on, ...idem() }));
  return { owner, profileId, on, issue };
}

describe('turned off for one person, the server refuses (MUT-2621)', () => {
  it('invoicing: no document can be issued', async () => {
    const h = issuingHarness({ invoicingForAll: true });
    const w = await issuing(h);
    expect((await w.issue()).status).toBe(201);
    await off(h.store, w.owner.userId, 'invoicing');
    expect((await w.issue()).status).toBe(404);
    await back(h.store, w.owner.userId, 'invoicing');
    expect((await w.issue()).status).toBe(201);
  });

  it('issuing_foreign_currency: a dollar document is refused, a shekel one still issues', async () => {
    const h = issuingHarness({ invoicingForAll: true });
    const w = await issuing(h);
    await grant(h.store, w.owner.userId, 'issuing_foreign_currency');
    await h.store.representativeRates.putMany([{ currency: 'USD', publishedOn: '2026-11-04', rate: '3.7', source: 'BOI', fetchedAt: new Date() }]);
    expect((await w.issue('USD')).status).toBe(201);
    await off(h.store, w.owner.userId, 'issuing_foreign_currency');
    const refused = await w.issue('USD');
    expect([refused.status, (await read(refused)).error.details?.reason]).toEqual([422, 'CURRENCY_NOT_SUPPORTED']);
    expect((await w.issue('ILS')).status).toBe(201);
  });

  it('issued_iqr: a new document gets no iQR', async () => {
    const h = issuingHarness({ invoicingForAll: true, issuedIqr: true });
    const w = await issuing(h);
    expect((await read(await w.issue())).hasIqr).toBe(true);
    await off(h.store, w.owner.userId, 'issued_iqr');
    expect((await read(await w.issue())).hasIqr).toBe(false);
  });

  it('iqr_reader: the reading job leaves the iQR unread', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const payload = JSON.stringify({ provider: 'iCount', vat_id: '514123456', name: 'Studio Dana Ltd', doctype: '305', docnum: '1042', date: '2026-11-22', cur: 'ILS', rate: '1', sum: '1000.00', vat: '180.00' });
    const storage = new MemoryAttachmentStorage();
    const reader = createReceiptReader({
      store: h.store,
      storage,
      ocr: { read: async () => ({ engine: 'rapid-tess', lines: receipt(['?']), pages: 1, qr: [payload] }) },
      dispatcher: { enqueue: async () => {} },
      logger: pino({ level: 'silent' }),
      now: h.now,
      iqrReader: true,
    });
    const documentNumber = async () => {
      const row = await h.store.expenseReceipts.create({ organizationId: owner.personalId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 4, receivedOn: '2026-11-05', uploadedByUserId: owner.userId, requestId: null }, h.now());
      storage.put(row.storageKey, { sizeBytes: 4, contentType: 'image/jpeg' }, new Uint8Array([1, 2, 3, 4]));
      await h.store.expenseReceipts.complete(owner.personalId, row.id, h.now(), 'PENDING');
      expect(await reader.readOne(row.id)).toBe('done');
      return JSON.stringify(await h.store.expenseReceipts.getById(owner.personalId, row.id));
    };
    expect(await documentNumber()).toContain('Studio Dana Ltd');
    await off(h.store, owner.userId, 'iqr_reader');
    expect(await documentNumber()).not.toContain('Studio Dana Ltd');
  });

  it('email_receipts: the senders’ routes answer 404', async () => {
    const h = operatorHarness({ emailReceipts: { on: true, allPaid: true } });
    const p = await desk(h);
    const token = await passwordSignIn(h, p.email, p.password);
    const door = async () => (await get(h, '/v1/receipt-email', token)).status;
    expect(await door()).toBe(200);
    await off(h.store, p.id, 'email_receipts');
    expect(await door()).toBe(404);
    await back(h.store, p.id, 'email_receipts');
    expect(await door()).toBe(200);
  });

  it('invoice_inbox: the inbox answers 404', async () => {
    const h = issuingHarness({
      attachments: new MemoryAttachmentStorage(),
      attachmentUrlTtlSeconds: 600,
      attachmentScan: true,
      receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
      receiptReadVerifier: { verify: async () => true },
      receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
      planCheckout: true,
      paymentsOpen: true,
      invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
    });
    const owner = await person(h);
    const on = owner.on(await businessOf(h, owner, 'Barmajiyat'));
    const door = async () => (await h.app.request('/v1/income-invoices', { headers: on })).status;
    expect(await door()).toBe(200);
    await off(h.store, owner.userId, 'invoice_inbox');
    expect(await door()).toBe(404);
    await back(h.store, owner.userId, 'invoice_inbox');
    expect(await door()).toBe(200);
  });

  it('agent_access: a connected agent is refused on its next call', async () => {
    const h = agentHarness({ app: { agentAccessForAll: true } });
    const p = await agentPerson(h, { flag: false });
    const { bearer } = await connect(h, p);
    expect((await initialize(h, bearer)).status).toBe(200);
    await off(h.store, p.userId, 'agent_access');
    expect([401, 403]).toContain((await initialize(h, bearer)).status);
    await back(h.store, p.userId, 'agent_access');
    expect((await initialize(h, bearer)).status).toBe(200);
  });

  it('accountant_access: no invite and no share link', async () => {
    const h = shareLinkHarness();
    const owner = await person(h, { sharing: false });
    await grant(h.store, owner.userId, 'accountant_access');
    const invite = () => h.app.request(`/v1/profiles/${owner.personalId}/accountants`, json({ email: 'hadi@books.ps', locale: 'en' }, { ...owner.auth, ...idem() }));
    const before = await invite();
    expect(before.status, await before.clone().text()).toBeLessThan(300);
    await off(h.store, owner.userId, 'accountant_access');
    expect((await invite()).status).toBe(404);
    expect((await createLink(h, owner, owner.personalId)).status).toBe(404);
  });

  it('team_access: no one can be invited', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner, 'Saleh & Co');
    await grant(h.store, owner.userId, 'team_access');
    expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'FIRM', reason: 'MUT-2621 test' }, ADMIN))).status).toBe(201);
    const invite = (email: string) => h.app.request('/v1/members/invitations', json({ email, role: 'BOOKKEEPER' }, { ...owner.on(profileId), ...idem() }));
    expect((await invite('a@studio.ps')).status).toBe(202);
    await off(h.store, owner.userId, 'team_access');
    const refused = await invite('b@studio.ps');
    expect([refused.status, (await read(refused)).error.code]).toEqual([403, 'TEAM_ACCESS_REQUIRED']);
  });

  it('partner_program: the partner’s own page answers 404', async () => {
    const h = operatorHarness({ partnerProgram: { on: true, attributeProvisioned: true, attributePilot: true } });
    const p = await desk(h);
    const token = await passwordSignIn(h, p.email, p.password);
    await grant(h.store, p.id, 'partner_program');
    const door = async () => (await get(h, '/v1/partner', token)).status;
    expect(await door()).toBe(200);
    await off(h.store, p.id, 'partner_program');
    expect(await door()).toBe(404);
  });

  it('trial_cap_90: the customer’s trial stops at 60 days again', async () => {
    const h = accountantHarness({ accountantProvisioning: true, accountantTrials: { pilotEndsAt: trialPilotEndsAtOf('2027-02-01'), cohort: 'accountant' } });
    const accountant = await person(h, { sharing: false });
    await h.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
    const created = await read(await h.app.request('/v1/accountant/customers', json({ email: 'owner@cafe-nour.ps', displayName: 'Samer Haddad', profileName: 'Café Nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'ar', trial: { days: 30 } }, { ...accountant.auth, ...idem() })));
    const userId = created.customer.userId as string;
    const change = () => h.app.request(`/v1/accountant/customers/${userId}/trial`, { ...json({ days: 90 }, { ...accountant.auth, ...idem() }), method: 'PUT' });
    await grant(h.store, userId, 'trial_cap_90');
    await off(h.store, userId, 'trial_cap_90');
    const refused = await change();
    expect([refused.status, (await read(refused)).error.details?.max]).toEqual([422, 60]);
    await back(h.store, userId, 'trial_cap_90');
    expect((await change()).status).toBe(200);
  });

  it('review_desk: the reviewer’s routes answer 404', async () => {
    const h = operatorHarness({ websiteOrigin: 'https://site.example' });
    const op = await operator(h);
    expect((await stepUp(h, op.token, op.auth)).status).toBe(200);
    const rev = await desk(h);
    const token = await passwordSignIn(h, rev.email, rev.password);
    expect((await h.app.request(`/v1/operator/reviewers/${rev.id}`, json({}, withSession(op.token), 'PUT'))).status).toBe(204);
    const door = async () => (await get(h, '/v1/reviews', token)).status;
    expect(await door()).toBe(200);
    await off(h.store, rev.id, 'review_desk');
    expect(await door()).toBe(404);
    await back(h.store, rev.id, 'review_desk');
    expect(await door()).toBe(200);
  });
});
