import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { Writable } from 'node:stream';
import type { MalafatRole } from '../repositories/ports.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { ADMIN, json, read, type Person } from './helpers/oauth-agent.js';
import { asPartnerFromMalafat, FIRM_ISSUER, setUpFromMalafat } from './helpers/malafat-issuing.js';
import { accountantHarness, businessOf, person as accountantPerson } from './helpers/accountants.js';
import { stepOf, totpAt } from '../auth/totp.js';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';

/**
 * MUT-725 (epic MUT-713, ADR-513 d1-d4): issuing on a Malafat firm, behind MALAFAT_FIRM_ISSUING. Partners and
 * Bookkeepers issue through their portal or phone session; Submitters see no documents; each document carries its
 * matter. Off, every issuing route answers 404 there, as before.
 */

let n = 0;
const idem = () => ({ 'idempotency-key': `key-${++n}-${Math.random().toString(36).slice(2, 10)}` });
const ISSUER = { legalName: 'Sader Law Office', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

function recordingLogger() {
  const lines: Array<Record<string, unknown>> = [];
  const stream = new Writable({ write(chunk, _enc, done) { for (const line of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(line)); done(); } });
  return { logger: pino({ level: 'info' }, stream), events: (name: string) => lines.filter((l) => l.event === name) };
}

async function firmFor(options: { on?: boolean; twoStep?: boolean } = {}) {
  const log = recordingLogger();
  const h = await delegatedHarness({ app: { cheques: true, malafatFirmIssuing: options.on ?? true, invoicingForAll: true, twoFactorIssuingGate: options.twoStep ?? false }, logger: log.logger });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  const key = { authorization: `Bearer ${firm.orgKey}` };
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...key, ...idem() })));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Haddad v. State', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `m-${++n}` } }, { ...key, ...idem() })));
  const today = h.now().toISOString().slice(0, 10);
  return { h, firm, partner, key, customer, project, today, log };
}
type Firm = Awaited<ReturnType<typeof firmFor>>;

const on = (p: Person, firm: MalafatFirm) => ({ ...p.cookie, 'x-mutaba3a-profile': firm.organizationId });

/** MUT-726: the setup of a managed firm is saved by its Partner from Malafat; branding comes from the brand pack. */
async function setUp(f: Firm) {
  await setUpFromMalafat(f.h, f.firm, f.partner);
}

/** An Owed on the matter, from a one-installment agreement Malafat writes with the firm's key. */
async function owedOnMatter(f: Firm, amount = '1000.00') {
  const body = { projectId: f.project.id, amount, pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: f.today, paymentTerms: 'EOM', installments: [{ label: 'Retainer', amount, trigger: { type: 'IMMEDIATE' } }] };
  const preview = await read(await f.h.app.request('/v1/agreements/preview', json(body, f.key)));
  const created = await read(await f.h.app.request('/v1/agreements', json({ ...body, previewToken: preview.previewToken }, { ...f.key, ...idem() })));
  expect(created.agreement, JSON.stringify(created)).toBeDefined();
  const list = await read(await f.h.app.request(`/v1/receivables?projectId=${f.project.id}`, { headers: f.key }));
  return (list.items as Array<{ id: string; agreementId: string }>).find((r) => r.agreementId === created.agreement.id)!;
}

const issue = (h: DelegatedHarness, headers: Record<string, string>, body: unknown) => h.app.request('/v1/issued-documents', json(body, { ...headers, ...idem() }));
const line = (amount: string) => [{ description: 'Legal services', kind: 'SERVICE', quantity: '1', unitPrice: amount, pricesIncludeVat: true }];
const invoiceOn = (f: Firm, owedId: string, amount = '1000.00') => ({ docType: 'TAX_INVOICE', documentDate: f.today, currency: 'ILS', language: 'ar', customerId: f.customer.id, fromEntry: { kind: 'owed', id: owedId }, pricesIncludeVat: true, lines: line(amount) });
const creditFor = (f: Firm, originalId: string, amount: string) => ({ docType: 'CREDIT_NOTE', documentDate: f.today, currency: 'ILS', language: 'ar', customerId: f.customer.id, originalId, pricesIncludeVat: true, lines: line(amount) });
const receiptFor = (f: Firm, appliesTo: string, amount: string) => ({ docType: 'RECEIPT', documentDate: f.today, currency: 'ILS', language: 'ar', customerId: f.customer.id, appliesToDocumentId: appliesTo, payment: { method: 'BANK', reference: null, receivedOn: f.today }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: amount }] });

async function member(f: Firm, role: MalafatRole) {
  return lawyer(f.h, f.firm, role);
}

/** MUT-2841: the old charge belongs to an earlier month, so a month's report does not read it with its own charges. */
describe('output VAT after an agreement’s terms are corrected (MUT-2841)', () => {
  // What the month of the invoice-receipt (590.00, 90.00 of it VAT) says must not move, whatever is corrected.
  it.each([
    ['the payment terms', {}, { paymentTerms: 'EOM_30' }, '590.00'],
    ['to without VAT', {}, { vatTreatment: 'EXEMPT' }, '590.00'],
    ['to with VAT', { vatTreatment: 'EXEMPT' }, { vatTreatment: 'STANDARD_RATED' }, '590.00'],
    ['to a lower amount', {}, { amount: '295.00', installments: [{ label: 'Fee', amount: '295.00', trigger: { type: 'IMMEDIATE' } }] }, '295.00'],
  ])('an invoice-receipt on money that had paid the old charge counts once in its month after a correction: %s', async (_what, first, correction, stays) => {
    const f = await firmFor();
    await setUp(f);
    const as = on(f.partner, f.firm);
    const post = async (path: string, body: unknown, headers: Record<string, string>, status: number) => {
      const res = await f.h.app.request(path, json(body, { ...headers, ...idem() }));
      expect(res.status, `${path} ${await res.clone().text()}`).toBe(status);
      return read(res);
    };
    const issuedOn = f.h.now();
    const monthOf = (at: Date) => at.toISOString().slice(0, 7);
    const earlier = new Date(issuedOn.getTime() - 40 * 86_400_000);
    f.h.setNow(earlier);
    await f.h.app.request('/v1/settings/vat', json({ rateBasisPoints: 1800, effectiveFrom: '2025-01-01' }, f.key, 'PUT'));
    const terms = { amount: '590.00', pricingBasis: 'VAT_INCLUSIVE', installments: [{ label: 'Fee', amount: '590.00', trigger: { type: 'IMMEDIATE' } }], ...first };
    const agreed = { ...terms, projectId: f.project.id, agreementDate: earlier.toISOString().slice(0, 10), paymentTerms: 'EOM' };
    const made = await post('/v1/agreements', { ...agreed, previewToken: (await post('/v1/agreements/preview', agreed, f.key, 200)).previewToken }, f.key, 201);
    f.h.setNow(issuedOn);
    const payment = await post('/v1/income', { kind: 'received', amount: '590.00', currency: 'ILS', occurredOn: f.today, customerId: f.customer.id, projectId: f.project.id }, as, 201);
    const allocations = [{ receivableId: made.installments[0].receivableId, amount: '590.00' }];
    await post(`/v1/payments/${payment.id}/allocations`, { allocations, previewToken: (await post('/v1/allocations/preview', { paymentId: payment.id, allocations }, f.key, 200)).previewToken }, f.key, 200);
    f.h.setNow(new Date(issuedOn.getTime() + 60_000));
    await post('/v1/issued-documents', { docType: 'TAX_INVOICE_RECEIPT', documentDate: f.today, currency: 'ILS', language: 'en', customerId: f.customer.id, fromEntry: { kind: 'received', id: payment.id }, pricesIncludeVat: true, lines: line('590.00') }, as, 201);
    const vat = async (from: string, to: string) => ((await read(await f.h.app.request(`/v1/summaries/vat?from=${from}&to=${to}`, { headers: as }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
    const month = (key: string) => vat(`${key}-01`, new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5)), 0)).toISOString().slice(0, 10));
    const reported = async () => ({ before: await month(monthOf(earlier)), issued: await month(monthOf(issuedOn)) });
    expect(await reported()).toEqual({ before: '0.00', issued: '90.00' });

    f.h.setNow(new Date(issuedOn.getTime() + 3_600_000));
    const changed = { ...terms, ...correction };
    const plan = await post(`/v1/agreements/${made.agreement.id}/correct/preview`, changed, f.key, 200);
    const corrected = await post(`/v1/agreements/${made.agreement.id}/correct`, { ...changed, reasonCode: 'ENTERED_BY_MISTAKE', previewToken: plan.previewToken }, f.key, 200);
    expect(corrected.allocations).toMatchObject([{ paymentId: payment.id, amount: stays }]);
    expect(await reported()).toEqual({ before: '0.00', issued: '90.00' });
  });
});

describe('output VAT when an agreement is corrected after another change (MUT-2845)', () => {
  // By the months of the charge, the invoice-receipt (590.00, 90.00 of it VAT) and the change.
  it.each([
    ['a cheque was returned', 'cheque', '590.00'],
    ['a cheque was returned, to a lower amount', 'cheque', '295.00'],
    ['the fee was lowered', 'fee', '590.00'],
  ])('moves no VAT after %s, corrected twice', async (_what, which, corrected) => {
    const f = await firmFor();
    await setUp(f);
    const as = on(f.partner, f.firm);
    const post = async (path: string, body: unknown, headers: Record<string, string>, status: number) => {
      const res = await f.h.app.request(path, json(body, { ...headers, ...idem() }));
      expect(res.status, `${path} ${await res.clone().text()}`).toBe(status);
      return read(res);
    };
    const D = 86_400_000;
    const day = (at: Date) => at.toISOString().slice(0, 10);
    const t1 = f.h.now();
    const t0 = new Date(t1.getTime() - 40 * D);
    const t2 = new Date(t1.getTime() + 40 * D);
    const months = [t0, t1, t2].map((d) => day(d).slice(0, 7));
    const fee = which === 'cheque' ? '590.00' : '1180.00';
    const termsOf = (amount: string, paymentTerms: string) => ({ amount, pricingBasis: 'VAT_INCLUSIVE', installments: [{ label: 'Fee', amount, trigger: { type: 'IMMEDIATE' } }], paymentTerms });
    f.h.setNow(t0);
    await f.h.app.request('/v1/settings/vat', json({ rateBasisPoints: 1800, effectiveFrom: '2025-01-01' }, f.key, 'PUT'));
    const agreed = { ...termsOf(fee, 'EOM'), projectId: f.project.id, agreementDate: day(t0) };
    const made = await post('/v1/agreements', { ...agreed, previewToken: (await post('/v1/agreements/preview', agreed, f.key, 200)).previewToken }, f.key, 201);
    f.h.setNow(t1);
    const payment = await post('/v1/income', { kind: 'received', amount: '590.00', currency: 'ILS', occurredOn: day(t1), customerId: f.customer.id, projectId: f.project.id, ...(which === 'cheque' ? { method: 'CHEQUE', cheque: { number: '1001', bankCode: '12', branch: '345', account: '123456', maturityOn: day(t1) } } : {}) }, as, 201);
    const allocations = [{ receivableId: made.installments[0].receivableId, amount: '590.00' }];
    await post(`/v1/payments/${payment.id}/allocations`, { allocations, previewToken: (await post('/v1/allocations/preview', { paymentId: payment.id, allocations }, f.key, 200)).previewToken }, f.key, 200);
    f.h.setNow(new Date(t1.getTime() + 60_000));
    await post('/v1/issued-documents', { docType: 'TAX_INVOICE_RECEIPT', documentDate: day(t1), currency: 'ILS', language: 'en', customerId: f.customer.id, fromEntry: { kind: 'received', id: payment.id }, pricesIncludeVat: true, lines: line('590.00') }, as, 201);
    const byMonth = async () => Promise.all(months.map(async (m) => {
        const to = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);
        return ((await read(await f.h.app.request(`/v1/summaries/vat?from=${m}-01&to=${to}`, { headers: as }))).currencies as Array<{ outputVat: string }>)[0]?.outputVat ?? '0.00';
      }));
    const STAYS = ['0.00', '90.00', '0.00'];
    expect(await byMonth()).toEqual(STAYS);
    f.h.setNow(t2);
    if (which === 'cheque') {
      const act = async (action: string, body?: unknown) => {
        const { items } = await read(await f.h.app.request('/v1/cheques', { headers: as }));
        const headers = { ...as, ...idem(), 'if-match': String(items[0].version) };
        const res = await f.h.app.request(`/v1/cheques/${items[0].id}/${action}`, body === undefined ? { method: 'POST', headers } : json(body, headers));
        expect(res.status, `${action} ${await res.clone().text()}`).toBe(200);
      };
      await act('deposit');
      await act('bounce', { returnedOn: day(t2), returnReasonCode: '2' });
    } else {
      const plan = await post(`/v1/agreements/${made.agreement.id}/reduce/preview`, { by: '590.00' }, f.key, 200);
      await post(`/v1/agreements/${made.agreement.id}/reduce`, { by: '590.00', reasonCode: 'OTHER', note: 'x', previewToken: plan.previewToken }, f.key, 200);
    }
    expect(await byMonth()).toEqual(STAYS);
    for (const [hours, paymentTerms] of [[1, 'EOM_30'], [2, 'EOM_60']] as const) {
      f.h.setNow(new Date(t2.getTime() + hours * 3_600_000));
      const changed = termsOf(corrected, paymentTerms);
      const plan = await post(`/v1/agreements/${made.agreement.id}/correct/preview`, changed, f.key, 200);
      await post(`/v1/agreements/${made.agreement.id}/correct`, { ...changed, reasonCode: 'ENTERED_BY_MISTAKE', previewToken: plan.previewToken }, f.key, 200);
      expect(await byMonth()).toEqual(STAYS);
    }
  });
});

describe('MALAFAT_FIRM_ISSUING off (MUT-725 AC1)', () => {
  it('every issuing route on a Malafat firm answers 404, as before', async () => {
    const f = await firmFor({ on: false });
    const as = on(f.partner, f.firm);
    expect((await f.h.app.request('/v1/issuer', json(ISSUER, as, 'PUT'))).status).toBe(404);
    expect((await f.h.app.request('/v1/issued-documents', { headers: as })).status).toBe(404);
    expect((await f.h.app.request('/v1/issuing/setup', { headers: as })).status).toBe(404);
    expect((await issue(f.h, as, { docType: 'TAX_INVOICE', documentDate: f.today, currency: 'ILS', language: 'ar', customerId: f.customer.id, projectId: f.project.id, lines: line('100.00') })).status).toBe(404);
  });
});

describe('MALAFAT_FIRM_ISSUING on (MUT-725)', () => {
  it('a Partner issues a tax invoice on an Owed of a matter; the document carries the matter and prints it (AC2, AC4, AC5)', async () => {
    const f = await firmFor();
    await setUp(f);
    const owed = await owedOnMatter(f);
    const res = await issue(f.h, on(f.partner, f.firm), invoiceOn(f, owed.id));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ docType: 'TAX_INVOICE', projectId: f.project.id, receivableId: owed.id, customer: { name: 'Haddad', matter: 'Haddad v. State' } });
    expect((await f.h.store.issuing.getById(f.firm.organizationId, doc.id))?.projectId).toBe(f.project.id);
    expect(f.log.events('firm_document_issued')).toEqual([expect.objectContaining({ doc_type: 'tax_invoice', surface: 'portal', managed_by: 'malafat' })]);
  });

  it('a Bookkeeper issues a tax invoice, a receipt on it and a credit note (AC4, AC6)', async () => {
    const f = await firmFor();
    await setUp(f);
    const bookkeeper = await member(f, 'BOOKKEEPER');
    const as = on(bookkeeper, f.firm);
    const owed = await owedOnMatter(f);
    const invoice = await read(await issue(f.h, as, invoiceOn(f, owed.id)));
    expect(invoice.number).toBe(1);
    const receipt = await issue(f.h, as, receiptFor(f, invoice.id, '400.00'));
    expect(receipt.status, await receipt.clone().text()).toBe(201);
    expect(await read(receipt)).toMatchObject({ docType: 'RECEIPT', projectId: f.project.id });
    const credit = await issue(f.h, as, creditFor(f, invoice.id, '600.00'));
    expect(credit.status, await credit.clone().text()).toBe(201);
    expect(await read(credit)).toMatchObject({ docType: 'CREDIT_NOTE', projectId: f.project.id, originalId: invoice.id });
  });

  it('a Partner issues a receipt on money they captured on the matter; it takes the payment\'s matter (AC4)', async () => {
    const f = await firmFor();
    await setUp(f);
    const as = on(f.partner, f.firm);
    const captured = await f.h.app.request('/v1/income', json({ kind: 'received', amount: '500.00', currency: 'ILS', occurredOn: f.today, customerId: f.customer.id, projectId: f.project.id }, { ...as, ...idem() }));
    expect(captured.status, await captured.clone().text()).toBe(201);
    const payment = await read(captured);
    const res = await issue(f.h, as, { docType: 'RECEIPT', documentDate: f.today, currency: 'ILS', language: 'he', customerId: f.customer.id, fromEntry: { kind: 'received', id: payment.id }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '500.00' }] });
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ docType: 'RECEIPT', paymentId: payment.id });
    const stored = await f.h.store.payments.getById(f.firm.organizationId, payment.id);
    expect(doc.projectId).toBe(stored?.projectId ?? null);
  });

  it('a Partner issues a credit note too (AC4)', async () => {
    const f = await firmFor();
    await setUp(f);
    const owed = await owedOnMatter(f);
    const invoice = await read(await issue(f.h, on(f.partner, f.firm), invoiceOn(f, owed.id)));
    expect((await issue(f.h, on(f.partner, f.firm), creditFor(f, invoice.id, '1000.00'))).status).toBe(201);
  });

  it('a Submitter gets 403 READ_ONLY_PROFILE reason ROLE on every issuing route, reads included (AC3)', async () => {
    const f = await firmFor();
    await setUp(f);
    const admin = on(await member(f, 'OFFICE_ADMIN'), f.firm);
    for (const res of [
      await f.h.app.request('/v1/issued-documents', { headers: admin }),
      await f.h.app.request('/v1/issuing/setup', { headers: admin }),
      await f.h.app.request('/v1/issuer', { headers: admin }),
      await issue(f.h, admin, { docType: 'TAX_INVOICE', documentDate: f.today, currency: 'ILS', language: 'ar', customerId: f.customer.id, projectId: f.project.id, lines: line('100.00') }),
    ]) {
      expect(res.status).toBe(403);
      expect(await read(res)).toMatchObject({ error: { code: 'READ_ONLY_PROFILE', details: { reason: 'ROLE' } } });
    }
    expect(f.log.events('issuing_refused')).toContainEqual(expect.objectContaining({ reason: 'role', surface: 'portal' }));
  });

  it('a Bookkeeper reads and issues but does not change the setup (Partners only)', async () => {
    const f = await firmFor();
    await setUp(f);
    const as = on(await member(f, 'BOOKKEEPER'), f.firm);
    expect((await f.h.app.request('/v1/issued-documents', { headers: as })).status).toBe(200);
    // MUT-726: the invoicing setup of a Malafat firm is changed in Malafat (by its Partner); MUT-1883: its branding by a
    // Partner in MTB3A. A Bookkeeper changes neither (403).
    const put = await f.h.app.request('/v1/issuer', json(ISSUER, as, 'PUT'));
    expect(put.status).toBe(403);
    expect(await read(put)).toMatchObject({ error: { code: 'READ_ONLY_PROFILE', details: { reason: 'NOT_OWNER' } } });
  });

  it('a free-standing document needs a matter of the document’s client (AC5)', async () => {
    const f = await firmFor();
    await setUp(f);
    const as = on(f.partner, f.firm);
    const body = { docType: 'TAX_INVOICE', documentDate: f.today, currency: 'ILS', language: 'ar', customerId: f.customer.id, pricesIncludeVat: true, lines: line('250.00') };
    const missing = await issue(f.h, as, body);
    expect(missing.status).toBe(422);
    expect(await read(missing)).toMatchObject({ error: { details: { field: 'projectId', reason: 'MATTER_REQUIRED' } } });
    const other = await read(await f.h.app.request('/v1/customers', json({ name: 'Khoury', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...f.key, ...idem() })));
    const mismatch = await issue(f.h, as, { ...body, customerId: other.id, projectId: f.project.id });
    expect(mismatch.status).toBe(422);
    expect(await read(mismatch)).toMatchObject({ error: { details: { field: 'projectId', reason: 'PROJECT_CUSTOMER_MISMATCH' } } });
    const ok = await issue(f.h, as, { ...body, projectId: f.project.id });
    expect(ok.status, await ok.clone().text()).toBe(201);
    const doc = await read(ok);
    expect(doc).toMatchObject({ projectId: f.project.id, customer: { matter: 'Haddad v. State' } });
    expect((await f.h.store.receivables.getById(f.firm.organizationId, doc.receivableId))?.projectId).toBe(f.project.id);
    expect(f.log.events('issuing_refused').map((e) => e.reason)).toEqual(expect.arrayContaining(['matter_required', 'project_customer_mismatch']));
  });

  it('with the two-step gate on, a session without two-step is 403 TWO_STEP_REQUIRED (AC4)', async () => {
    const f = await firmFor({ twoStep: true });
    const res = await f.h.app.request('/v1/issuer', json(ISSUER, on(f.partner, f.firm), 'PUT'));
    expect(res.status).toBe(403);
    expect(await read(res)).toMatchObject({ error: { code: 'TWO_FACTOR_SETUP_REQUIRED', details: { reason: 'TWO_STEP_REQUIRED', enrolled: false } } });
    expect(f.log.events('issuing_refused')).toContainEqual(expect.objectContaining({ reason: 'two_step_required' }));
  });

  it('invoicingOn agrees with the gate: on only with the switch (AC8)', async () => {
    const f = await firmFor();
    const organization = (await f.h.store.organizations.getById(f.firm.organizationId))!;
    expect(await invoicingOn(f.h.store, organization, true, false)).toBe(false);
    expect(await invoicingOn(f.h.store, organization, true, true)).toBe(true);
    expect(await invoicingOn(f.h.store, organization, false, true)).toBe(false);
  });
});

describe('two-step for a person who signs in only with Malafat (MUT-725 plan addendum, ADR-274, ADR-421)', () => {
  it('an account without a password of its own turns two-step on from its session (app + mailed code) and then passes the issuing gate', async () => {
    const h = accountantHarness({ twoFactorIssuingGate: true, invoicingForAll: true });
    const p = await accountantPerson(h);
    // A Sign in with Malafat account never chose a password (MUT-596).
    (h.store as unknown as { people: Map<string, { passwordChosen: boolean }> }).people.get(p.userId)!.passwordChosen = false;
    const profileId = await businessOf(h, p);
    const before = await h.app.request('/v1/issuer', json(ISSUER, p.on(profileId), 'PUT'));
    expect(await read(before)).toMatchObject({ error: { code: 'TWO_FACTOR_SETUP_REQUIRED', details: { reason: 'TWO_STEP_REQUIRED', enrolled: false } } });
    const started = await read(await h.app.request('/v1/me/two-factor/enrolment', json({ method: 'totp' }, p.auth)));
    expect(started).toMatchObject({ method: 'totp', emailCodeRequired: true });
    const emailCode = h.transport.list({ to: p.email }).at(-1)?.text.match(/^\d{6}$/m)?.[0] ?? '';
    const done = await h.app.request('/v1/me/two-factor/enrolment/confirm', json({ enrolmentToken: started.enrolmentToken, code: totpAt(started.secret, stepOf(h.now())), emailCode }, p.auth));
    expect(done.status, await done.clone().text()).toBe(201);
    expect((await h.app.request('/v1/issuer', json(ISSUER, p.on(profileId), 'PUT'))).status).toBe(200);
  });
});

describe('what stays true on a Malafat firm (MUT-725 AC6, AC7)', () => {
  it('AC6: a payment an issued receipt stands on is refused with 409 HAS_DOCUMENT on reverse (a credit note on an invoice: see above)', async () => {
    const f = await firmFor();
    await setUp(f);
    const as = on(f.partner, f.firm);
    const payment = await read(await f.h.app.request('/v1/income', json({ kind: 'received', amount: '500.00', currency: 'ILS', occurredOn: f.today, customerId: f.customer.id, projectId: f.project.id }, { ...as, ...idem() })));
    const receipt = await issue(f.h, as, { docType: 'RECEIPT', documentDate: f.today, currency: 'ILS', language: 'ar', customerId: f.customer.id, fromEntry: { kind: 'received', id: payment.id }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '500.00' }] });
    expect(receipt.status, await receipt.clone().text()).toBe(201);
    const reverse = await f.h.app.request(`/v1/payments/${payment.id}/reverse`, json({ reason: 'Wrong amount' }, { ...as, ...idem() }));
    expect(reverse.status, await reverse.clone().text()).toBe(409);
    expect((await read(reverse)).error.details.reason).toBe('HAS_DOCUMENT');
    expect(await f.h.store.payments.getById(f.firm.organizationId, payment.id)).toMatchObject({ status: 'POSTED' });
  });

  it('AC7: the Tax Authority allocation number is taken for a big invoice to a business on a Malafat firm', async () => {
    const client = new FakeTaxAuthority();
    const box = new TokenBox('route-test-secret-with-at-least-32-characters');
    const log = recordingLogger();
    const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true, taxAuthority: { client, box, stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 } }, logger: log.logger });
    const firm = await malafatFirm(h);
    const partner = await lawyer(h, firm, 'PARTNER');
    const key = { authorization: `Bearer ${firm.orgKey}` };
    const as = on(partner, firm);
    const { key: stepUpKey } = await setUpFromMalafat(h, firm, partner, { ...FIRM_ISSUER, vatId: '777777715' });
    const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.', taxId: '516123452', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...key, ...idem() })));
    const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Acme retainer', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `m-${++n}` } }, { ...key, ...idem() })));
    const today = h.now().toISOString().slice(0, 10);
    const big = { docType: 'TAX_INVOICE', documentDate: today, currency: 'ILS', language: 'he', customerId: customer.id, projectId: project.id, lines: line('6000.00') };
    const notConnected = await issue(h, as, big);
    expect(notConnected.status).toBe(409);
    expect((await read(notConnected)).error.details).toMatchObject({ reason: 'TAX_AUTHORITY_NOT_CONNECTED' });
    expect((await h.app.request(`/admin/v1/organizations/${firm.organizationId}/malafat-delegation`, json({ enabled: true, returnHosts: ['https://office.malafat.app'] }, ADMIN))).status).toBeLessThan(500);
    const conn = await connectDelegated(h, partner, firm);
    const startedRes = await h.app.request('/v1/issuing/tax-authority/connect', json({ returnTo: 'https://office.malafat.app/admin/settings/invoicing' }, await asPartnerFromMalafat(h, firm, partner, conn, stepUpKey)));
    expect(startedRes.status, await startedRes.clone().text()).toBe(200);
    const state = new URL((await read(startedRes)).authorizeUrl).searchParams.get('state')!;
    expect((await h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(state)}`)).status).toBe(302);
    const res = await issue(h, as, big);
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ allocationNumber: '000100001', projectId: project.id });
    expect(client.approvals).toHaveLength(1);
  });
});

/**
 * MAL-1816: Malafat reads a client's statement with the firm's key. With invoicing on, the route looked up the document
 * tags, which only a person's session may read, and the whole statement was refused. The key gets the statement it had
 * before invoicing: the lines and balances, no document tags, and no issuing read it could not make before.
 */
describe('the firm key reads a client statement while invoicing is on (MAL-1816)', () => {
  type Line = { kind: string; debit: string; credit: string; documents: unknown[]; due: unknown };
  const statementOf = (f: Firm, headers: Record<string, string>) => f.h.app.request(`/v1/customers/${f.customer.id}/statement?currency=ILS`, { headers });

  async function payOn(f: Firm, owedId: string, amount: string) {
    const allocations = [{ receivableId: owedId, amount }];
    const preview = await read(await f.h.app.request('/v1/allocations/preview', json({ customerId: f.customer.id, currency: 'ILS', amount, allocations }, f.key)));
    const res = await f.h.app.request('/v1/payments', json({ customerId: f.customer.id, currency: 'ILS', amount, receivedOn: f.today, method: 'BANK', allocations, previewToken: preview.previewToken }, { ...f.key, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
  }

  it('answers 200 with the charge and the payment, and no document tags', async () => {
    const f = await firmFor();
    const owed = await owedOnMatter(f);
    await payOn(f, owed.id, '400.00');
    const res = await statementOf(f, f.key);
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    const lines = body.lines as Line[];
    expect(lines.map((l) => l.kind).sort()).toEqual(['CHARGE', 'PAYMENT']);
    expect(body.closingBalance).toBe('600.00');
    expect(lines.every((l) => l.documents.length === 0 && l.due === null)).toBe(true);
  });

  it('a person session still gets the document on its line; the key gets the same line without it', async () => {
    const f = await firmFor();
    await setUp(f);
    const owed = await owedOnMatter(f);
    const as = on(f.partner, f.firm);
    const issued = await issue(f.h, as, invoiceOn(f, owed.id));
    expect(issued.status, await issued.clone().text()).toBe(201);
    const bySession = (await read(await statementOf(f, as))).lines as Line[];
    expect(bySession.find((l) => l.kind === 'CHARGE')!.documents).toHaveLength(1);
    const byKey = await statementOf(f, f.key);
    expect(byKey.status, await byKey.clone().text()).toBe(200);
    expect(((await read(byKey)).lines as Line[]).find((l) => l.kind === 'CHARGE')!.documents).toEqual([]);
  });

  it('another firm’s key and a key without the payments scope are still refused', async () => {
    const f = await firmFor();
    const owed = await owedOnMatter(f);
    await payOn(f, owed.id, '400.00');
    const other = await malafatFirm(f.h);
    expect((await statementOf(f, { authorization: `Bearer ${other.orgKey}` })).status).toBe(404);
    const narrow = await read(await f.h.app.request(`/admin/v1/organizations/${f.firm.organizationId}/api-keys`, json({ name: 'No money', scopes: ['customers:read'] }, ADMIN)));
    const refused = await statementOf(f, { authorization: `Bearer ${narrow.secret}` });
    expect(refused.status).toBe(403);
  });

  it('the key still reads no issuing route', async () => {
    const f = await firmFor();
    await setUp(f);
    for (const path of ['/v1/issued-documents', '/v1/issuing/setup', '/v1/issuer', '/v1/documents-due']) {
      const res = await f.h.app.request(path, { headers: f.key });
      expect(res.status, path).toBe(403);
      expect((await read(res)).error.code, path).toBe('PRINCIPAL_NOT_ACCEPTED');
    }
  });
});
