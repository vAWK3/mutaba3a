import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { payDetailsUntilFrom } from '../pay-methods/rules.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, DAY, idem, issuingHarness, json, person, read, SAME_ORIGIN, shared, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-2274 (epic MUT-2005): ways to pay over the routes, on the memory store. The business's set (If-Match, owners
 * write), the bank opt-in (the owner's switch is the consent; another printed account needs it again), the payment
 * link's checks, a customer's choice, the flag (env or the owner's grant), personal profiles, the accountant's masked
 * read, and the public statement page: `pay` absent while off, the link's snapshot only, the 60-day window, nothing of
 * another customer, and the beacon (guards, events without a person or an amount, once per 30 minutes).
 */
const ISSUER = { legalName: 'Haddad Studio Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const PRINTED = { kind: 'BANK', bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Rana Haddad', iban: 'IL720125320000000284417', onDocuments: true };

function harness(options: { on?: boolean } = {}) {
  const events = memoryServerEvents();
  return { ...issuingHarness({ store: new MemoryLedgerStore(), howToPay: options.on ?? true, businessDetails: true, customerReminders: true, serverEvents: events }), events };
}
type H = ReturnType<typeof harness> & AccountantHarness;

async function world(h: H, options: { issuer?: boolean; account?: boolean } = {}) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  const on = owner.on(profileId);
  if (options.issuer !== false) expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  const account = options.account !== false ? await read(await h.app.request('/v1/payment-accounts', json(PRINTED, { ...on, ...idem() }))) : null;
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const other = await read(await h.app.request('/v1/customers', json({ name: 'Khatib Trading' }, { ...on, ...idem() })));
  const get = async (headers = on) => read(await h.app.request('/v1/pay-methods', { headers }));
  const put = (methods: Array<Record<string, unknown>>, version: number, headers = on) => h.app.request('/v1/pay-methods', json({ methods }, { ...headers, 'if-match': String(version) }, 'PUT'));
  return { owner, profileId, on, account, customerId: customer.id as string, otherId: other.id as string, get, put };
}
type W = Awaited<ReturnType<typeof world>>;

const reasonOf = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason });

/** Bank, phone, office, cheque and cash on; cash off by default. */
async function fullSet(w: W) {
  const res = await w.put(
    [
      { kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: w.account.id },
      { kind: 'PAY_LINK', onByDefault: true, url: 'https://pay.example.test/haddad' },
      { kind: 'PHONE', onByDefault: true },
      { kind: 'OFFICE', onByDefault: true, officeHours: 'Sun–Thu 9–17' },
      { kind: 'CHEQUE', onByDefault: true },
      { kind: 'CASH', onByDefault: false },
    ],
    1,
  );
  expect(res.status).toBe(200);
  return read(res);
}

async function liveLink(h: H, w: W, customerId = w.customerId) {
  const link = await read(await h.app.request(`/v1/customers/${customerId}/statement-links`, json({ currency: 'ILS', language: 'en' }, w.on)));
  const token = /\/s#([A-Za-z0-9_-]{22})$/.exec(link.url as string)![1]!;
  return { id: link.id as string, token };
}
const view = (h: H, token: string, headers: Record<string, string> = SAME_ORIGIN) => h.app.request('/v1/statement-links/view', json({ token }, headers));
const beacon = (h: H, body: Record<string, unknown>, headers: Record<string, string> = SAME_ORIGIN) => h.app.request('/v1/statement-links/pay-event', json(body, headers));

describe('the business’s ways to pay (MUT-2274)', () => {
  it('starts empty at version 1, replaces the ordered set with If-Match, and shows what a customer sees', async () => {
    const h = harness();
    const w = await world(h);
    expect(await w.get()).toEqual({ version: 1, printedAccount: { id: w.account.id, tail: '4417', bankCode: '12', bankName: null }, methods: [] });
    const set = await fullSet(w);
    expect(set.version).toBe(2);
    expect(set.methods.map((m: Loose) => m.kind)).toEqual(['BANK_TRANSFER', 'PAY_LINK', 'PHONE', 'OFFICE', 'CHEQUE', 'CASH']);
    expect(set.methods[0]).toMatchObject({ complete: true, bankSharedAt: h.now().toISOString(), shows: { kind: 'BANK_TRANSFER', accountNumber: '284417', branchCode: '532', holderName: 'Rana Haddad' } });
    expect(set.methods[2].shows).toEqual({ kind: 'PHONE', phone: '0501234567' });
    expect(set.methods[3].shows).toEqual({ kind: 'OFFICE', address: 'Main St 1', city: 'Nazareth', hours: 'Sun–Thu 9–17' });
    expect(set.methods[4].shows).toEqual({ kind: 'CHEQUE', payee: 'Haddad Studio Ltd.' });
    // A stale version is refused; a reorder keeps the ids.
    expect((await w.put([{ kind: 'CASH', onByDefault: true }], 1)).status).toBe(409);
    const reordered = await read(await w.put([{ kind: 'CASH', onByDefault: true }, { kind: 'PHONE', onByDefault: true }], 2));
    expect(reordered.methods.map((m: Loose) => [m.kind, m.id])).toEqual([['CASH', set.methods[5].id], ['PHONE', set.methods[2].id]]);
    // Audit rows name kinds, never a value.
    const audit = JSON.stringify(await h.store.audit.listByOrganization(w.profileId, 100));
    expect(audit).toContain('pay_method.changed');
    expect(audit).toContain('pay_method.bank_share_confirmed');
    expect(audit).not.toMatch(/284417|pay\.example|0501234567|Main St/);
  });

  it('checks each way: one of a kind, its own fields only, an https payment link', async () => {
    const h = harness();
    const w = await world(h);
    expect(await reasonOf(await w.put([{ kind: 'CASH', onByDefault: true }, { kind: 'CASH', onByDefault: false }], 1))).toEqual({ status: 422, reason: 'DUPLICATE_KIND' });
    expect(await reasonOf(await w.put([{ kind: 'CASH', onByDefault: true, url: 'https://x.test' }], 1))).toEqual({ status: 422, reason: 'FIELD_NOT_ALLOWED' });
    expect(await reasonOf(await w.put([{ kind: 'PHONE', onByDefault: true, officeHours: '9-5' }], 1))).toEqual({ status: 422, reason: 'FIELD_NOT_ALLOWED' });
    for (const url of ['http://pay.example.test', 'javascript:alert(1)', 'https://me:pw@pay.example.test', `https://pay.example.test/${'a'.repeat(300)}`]) {
      expect(await reasonOf(await w.put([{ kind: 'PAY_LINK', onByDefault: true, url }], 1))).toEqual({ status: 422, reason: 'PAY_LINK_INVALID' });
    }
  });

  it('bank transfer: the owner’s switch on the printed account is the consent; a new printed account needs it again', async () => {
    const h = harness();
    const none = await world(h, { account: false });
    expect(await reasonOf(await none.put([{ kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: '00000000-0000-4000-8000-000000000001' }], 1))).toEqual({ status: 409, reason: 'NO_PRINTED_ACCOUNT' });
    const w = await world(h);
    expect(await reasonOf(await w.put([{ kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: '00000000-0000-4000-8000-000000000001' }], 1))).toEqual({ status: 409, reason: 'BANK_SHARE_NOT_CONFIRMED' });
    const set = await read(await w.put([{ kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: w.account.id }, { kind: 'CASH', onByDefault: true }], 1));
    expect(set.methods[0].complete).toBe(true);
    // Another account becomes the printed one: the bank way stops showing until the owner turns the new one on.
    const second = await read(await h.app.request('/v1/payment-accounts', json({ ...PRINTED, accountNumber: '991234', iban: null }, { ...w.on, ...idem() })));
    const after = await w.get();
    expect(after.printedAccount.id).toBe(second.id);
    expect(after.methods[0]).toMatchObject({ complete: false, shows: null, paymentAccountId: w.account.id });
    // An autosave of the other ways keeps it as it was (still off); naming the new account turns it on.
    const kept = await read(await w.put([{ kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: w.account.id }, { kind: 'CASH', onByDefault: false }], after.version));
    expect(kept.methods[0].complete).toBe(false);
    const turned = await read(await w.put([{ kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: second.id }, { kind: 'CASH', onByDefault: false }], kept.version));
    expect(turned.methods[0]).toMatchObject({ complete: true, shows: { accountNumber: '991234' } });
  });

  it('a customer’s own choice, back to the business’s with DELETE; unknown ways refused', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    const path = `/v1/customers/${w.customerId}/pay-methods`;
    const before = await read(await h.app.request(path, { headers: w.on }));
    expect(before).toMatchObject({ custom: false, payMethodIds: [ids.BANK_TRANSFER, ids.PAY_LINK, ids.PHONE, ids.OFFICE, ids.CHEQUE] });
    const chosen = await read(await h.app.request(path, json({ payMethodIds: [ids.CASH, ids.PHONE] }, w.on, 'PUT')));
    expect(chosen).toMatchObject({ custom: true, payMethodIds: [ids.CASH, ids.PHONE] });
    expect(chosen.shows.map((m: Loose) => m.kind)).toEqual(['PHONE', 'CASH']);
    expect(await reasonOf(await h.app.request(path, json({ payMethodIds: ['00000000-0000-4000-8000-000000000009'] }, w.on, 'PUT')))).toEqual({ status: 422, reason: 'UNKNOWN_PAY_METHOD' });
    expect((await h.app.request(path, { method: 'DELETE', headers: w.on })).status).toBe(204);
    expect((await read(await h.app.request(path, { headers: w.on }))).custom).toBe(false);
  });

  it('accountants read the account number masked and write nothing; personal profiles have no ways to pay', async () => {
    const h = harness();
    const w = await world(h);
    await fullSet(w);
    const accountant = await shared(h, w.owner, w.profileId);
    const seen = await read(await h.app.request('/v1/pay-methods', { headers: accountant.on(w.profileId) }));
    expect(seen.methods[0].shows).toMatchObject({ accountNumber: '••4417', iban: '••4417' });
    expect(JSON.stringify(seen)).not.toContain('284417');
    expect((await w.put([], 2, accountant.on(w.profileId))).status).toBe(403);
    expect((await h.app.request(`/v1/customers/${w.customerId}/pay-methods`, { method: 'DELETE', headers: accountant.on(w.profileId) })).status).toBe(403);
    expect(await reasonOf(await h.app.request('/v1/pay-methods', { headers: w.owner.on(w.owner.personalId) }))).toEqual({ status: 404, reason: 'NOT_A_BUSINESS_PROFILE' });
  });

  it('is dark while HOW_TO_PAY is off, unless the owner holds the `how_to_pay` grant', async () => {
    const h = harness({ on: false });
    const w = await world(h);
    expect((await h.app.request('/v1/pay-methods', { headers: w.on })).status).toBe(404);
    expect((await read(await h.app.request('/v1/me', { headers: w.owner.auth }))).user.features).not.toContain('how_to_pay');
    expect((await h.app.request(`/admin/v1/users/${w.owner.userId}/features/how_to_pay`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    expect((await h.app.request('/v1/pay-methods', { headers: w.on })).status).toBe(200);
    expect((await read(await h.app.request('/v1/me', { headers: w.owner.auth }))).user.features).toContain('how_to_pay');
    const on = harness();
    const w2 = await world(on);
    expect((await read(await on.app.request('/v1/me', { headers: w2.owner.auth }))).user.features).toContain('how_to_pay');
  });
});

describe('the statement page’s ways to pay (MUT-2274)', () => {
  it('shows the link’s snapshot only, bank and link for 60 days after the send, with no referrer', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    const link = await liveLink(h, w);
    // Never sent with ways to pay: none (OLD_LINKS_SHOW_NONE).
    const old = await view(h, link.token);
    expect(old.headers.get('referrer-policy')).toBe('no-referrer');
    expect((await read(old)).pay).toBeNull();
    await h.store.statementLinks.setPay({ organizationId: w.profileId, id: link.id, payMethodIds: [ids.BANK_TRANSFER, ids.PHONE, ids.CASH], payDetailsUntil: payDetailsUntilFrom(h.now()) });
    const page = await read(await view(h, link.token));
    expect(page.pay.methods).toEqual([
      { kind: 'BANK_TRANSFER', bankCode: '12', bankName: null, branchCode: '532', accountNumber: '284417', holderName: 'Rana Haddad', iban: 'IL720125320000000284417' },
      { kind: 'PHONE', phone: '0501234567' },
      { kind: 'CASH' },
    ]);
    // No card data, ever: the shape has no card field at all.
    expect(JSON.stringify(page.pay)).not.toMatch(/card|tail|cvv|expiry/i);
    h.setNow(new Date(h.now().getTime() + 61 * DAY));
    expect((await read(await view(h, link.token))).pay.methods.map((m: Loose) => m.kind)).toEqual(['PHONE', 'CASH']);
  });

  it('a way turned off disappears from every link at once; another customer’s link shows only its own', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    const mine = await liveLink(h, w);
    const theirs = await liveLink(h, w, w.otherId);
    await h.store.statementLinks.setPay({ organizationId: w.profileId, id: mine.id, payMethodIds: [ids.PHONE, ids.CHEQUE], payDetailsUntil: payDetailsUntilFrom(h.now()) });
    await h.store.statementLinks.setPay({ organizationId: w.profileId, id: theirs.id, payMethodIds: [ids.CASH], payDetailsUntil: payDetailsUntilFrom(h.now()) });
    expect((await read(await view(h, theirs.token))).pay.methods).toEqual([{ kind: 'CASH' }]);
    await w.put([{ kind: 'CHEQUE', onByDefault: true }, { kind: 'CASH', onByDefault: true }], set.version);
    expect((await read(await view(h, mine.token))).pay.methods).toEqual([{ kind: 'CHEQUE', payee: 'Haddad Studio Ltd.' }]);
  });

  it('carries no `pay` while the flag is off for the profile', async () => {
    const h = harness({ on: false });
    const w = await world(h);
    const link = await liveLink(h, w);
    expect(await read(await view(h, link.token))).not.toHaveProperty('pay');
    expect((await beacon(h, { token: link.token, event: 'opened' })).status).toBe(404);
  });

  it('the beacon: same guards as the page, events with no person or amount, opened once per 30 minutes, never an open', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    const link = await liveLink(h, w);
    await h.store.statementLinks.setPay({ organizationId: w.profileId, id: link.id, payMethodIds: [ids.BANK_TRANSFER, ids.PAY_LINK, ids.PHONE], payDetailsUntil: payDetailsUntilFrom(h.now()) });
    expect((await beacon(h, { token: link.token, event: 'opened' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await beacon(h, { token: 'A'.repeat(22), event: 'opened' })).status).toBe(404);
    expect((await beacon(h, { token: link.token, event: 'used', method: 'bank' })).status).toBe(422);
    expect((await beacon(h, { token: link.token, event: 'opened' })).status).toBe(204);
    expect((await beacon(h, { token: link.token, event: 'opened' })).status).toBe(204);
    expect((await beacon(h, { token: link.token, event: 'used', method: 'bank', action: 'copy_all' })).status).toBe(204);
    const payEvents = h.events.events.filter((e) => e.name.startsWith('pay_'));
    expect(payEvents).toEqual([
      { name: 'pay_page_opened', properties: { methods_count: 3, has_bank: true, has_pay_link: true, days_since_sent_bucket: 'd0_1' } },
      { name: 'pay_method_used', properties: { method: 'bank', action: 'copy_all' } },
    ]);
    expect(JSON.stringify(payEvents)).not.toMatch(/Acme|Haddad|284417|0501234567|organization|customer/i);
    expect((await h.store.statementLinks.getById(w.profileId, link.id))!.openCount).toBe(0);
    h.setNow(new Date(h.now().getTime() + 31 * 60_000));
    await beacon(h, { token: link.token, event: 'opened' });
    expect(h.events.events.filter((e) => e.name === 'pay_page_opened')).toHaveLength(2);
    // A link turned off answers 410, as the page does.
    expect((await h.app.request(`/v1/statement-links/${link.id}`, { method: 'DELETE', headers: w.on })).status).toBe(200);
    expect((await beacon(h, { token: link.token, event: 'opened' })).status).toBe(410);
  });

  it('the reminder’s event says whether its link carries ways to pay', async () => {
    const h = harness();
    const w = await world(h);
    await fullSet(w);
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, w.on, 'PUT'))).status).toBe(200);
    const doc = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-10-01', dueDate: '2026-10-15', currency: 'ILS', language: 'en', customerId: w.customerId, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] }, { ...w.on, ...idem() }));
    expect(doc.status).toBe(201);
    expect((await h.app.request(`/v1/customers/${w.customerId}/reminders`, json({ currency: 'ILS', channel: 'copy' }, { ...w.on, ...idem() }))).status).toBe(201);
    expect(h.events.events.find((e) => e.name === 'customer_reminded')?.properties.has_pay_methods).toBe(true);
  });
});

describe('a send carries the request’s ways to pay and language (MUT-2275)', () => {
  async function owed(h: H, w: W) {
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, w.on, 'PUT'))).status).toBe(200);
    const doc = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-10-01', dueDate: '2026-10-15', currency: 'ILS', language: 'en', customerId: w.customerId, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] }, { ...w.on, ...idem() }));
    expect(doc.status).toBe(201);
  }
  const remind = (h: H, w: W, body: Record<string, unknown>) => h.app.request(`/v1/customers/${w.customerId}/reminders`, json({ currency: 'ILS', channel: 'copy', ...body }, { ...w.on, ...idem() }));
  const draft = async (h: H, w: W, body: Record<string, unknown> = {}) => read(await h.app.request(`/v1/customers/${w.customerId}/reminders/draft`, json({ currency: 'ILS', ...body }, w.on)));
  const kinds = (page: Loose) => page.pay.methods.map((m: Loose) => m.kind);

  it('a reminder stores the business’s default ways and its language on the link; the page shows them', async () => {
    const h = harness();
    const w = await world(h);
    await fullSet(w);
    await owed(h, w);
    const d = await draft(h, w, { language: 'ar' });
    expect(d.payMethodIds).toHaveLength(5);
    const link = await liveLink(h, w);
    expect((await read(await view(h, link.token))).pay).toBeNull();
    expect((await remind(h, w, { language: 'he' })).status).toBe(201);
    const page = await read(await view(h, link.token));
    expect(page.language).toBe('he');
    expect(kinds(page)).toEqual(['BANK_TRANSFER', 'PAY_LINK', 'PHONE', 'OFFICE', 'CHEQUE']);
    // The window starts at the send.
    h.setNow(new Date(h.now().getTime() + 61 * DAY));
    expect(kinds(await read(await view(h, link.token)))).toEqual(['PHONE', 'OFFICE', 'CHEQUE']);
  });

  it('this send’s ticks win over the customer’s choice, which wins over the business’s; [] shows none', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    await owed(h, w);
    const link = await liveLink(h, w);
    expect((await h.app.request(`/v1/customers/${w.customerId}/pay-methods`, json({ payMethodIds: [ids.CASH, ids.PHONE] }, w.on, 'PUT'))).status).toBe(200);
    expect((await remind(h, w, {})).status).toBe(201);
    expect(kinds(await read(await view(h, link.token)))).toEqual(['PHONE', 'CASH']);
    // The draft shows what the send would show, and writes nothing.
    expect((await draft(h, w, { payMethodIds: [ids.CHEQUE] })).payMethodIds).toEqual([ids.CHEQUE]);
    expect(kinds(await read(await view(h, link.token)))).toEqual(['PHONE', 'CASH']);
    expect((await remind(h, w, { payMethodIds: [ids.CHEQUE, ids.BANK_TRANSFER] })).status).toBe(201);
    expect(kinds(await read(await view(h, link.token)))).toEqual(['BANK_TRANSFER', 'CHEQUE']);
    expect((await remind(h, w, { payMethodIds: [] })).status).toBe(201);
    expect((await read(await view(h, link.token))).pay).toBeNull();
    const sent = h.events.events.filter((e) => e.name === 'customer_reminded').map((e) => e.properties.has_pay_methods);
    expect(sent).toEqual([true, true, false]);
  });

  it('the draft says what the link will show (labels, never the account number) and where it came from', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    await owed(h, w);
    const none = await draft(h, w);
    expect(none.payMethodsSource).toBe('business');
    expect(none.payMethods.map((m: Loose) => m.kind)).toEqual(['BANK_TRANSFER', 'PAY_LINK', 'PHONE', 'OFFICE', 'CHEQUE']);
    expect(none.payMethods[0]).toMatchObject({ id: ids.BANK_TRANSFER, kind: 'BANK_TRANSFER', last4: '4417' });
    expect(none.payMethods[1]).toMatchObject({ urlHost: 'pay.example.test' });
    expect(none.payMethods[4]).toMatchObject({ payee: 'Haddad Studio Ltd.' });
    expect(JSON.stringify(none.payMethods)).not.toContain('284417');
    expect((await draft(h, w, { payMethodIds: [ids.CASH] })).payMethodsSource).toBe('request');
    expect((await draft(h, w, { payMethodIds: [] })).payMethods).toEqual([]);
    expect((await h.app.request(`/v1/customers/${w.customerId}/pay-methods`, json({ payMethodIds: [ids.PHONE] }, w.on, 'PUT'))).status).toBe(200);
    expect(await draft(h, w)).toMatchObject({ payMethodsSource: 'customer', payMethodIds: [ids.PHONE] });
    expect((await h.app.request(`/v1/customers/${w.customerId}/pay-methods`, { method: 'DELETE', headers: w.on })).status).toBeLessThan(300);
    expect((await draft(h, w, { payMethodIds: [] })).payMethodsSource).toBe('request');
  });

  it('a bad tick writes nothing: unknown or archived 422 PAY_METHOD_UNKNOWN, bank without its consent 409 BANK_SHARE_NOT_CONFIRMED', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    await owed(h, w);
    const link = await liveLink(h, w);
    const unknown = '00000000-0000-4000-8000-000000000009';
    expect(await reasonOf(await remind(h, w, { payMethodIds: [unknown] }))).toEqual({ status: 422, reason: 'PAY_METHOD_UNKNOWN' });
    expect(await reasonOf(await h.app.request(`/v1/customers/${w.customerId}/reminders/draft`, json({ currency: 'ILS', payMethodIds: [unknown] }, w.on)))).toEqual({ status: 422, reason: 'PAY_METHOD_UNKNOWN' });
    expect(await reasonOf(await h.app.request(`/v1/customers/${w.customerId}/statement-links`, json({ currency: 'ILS', language: 'en', payMethodIds: [unknown] }, w.on)))).toEqual({ status: 422, reason: 'PAY_METHOD_UNKNOWN' });
    expect((await read(await h.app.request(`/v1/customers/${w.customerId}/reminders`, { headers: w.on }))).items).toEqual([]);
    expect((await read(await view(h, link.token))).pay).toBeNull();
    // An archived way is unknown.
    const kept = set.methods.filter((m: Loose) => m.kind !== 'CASH').map((m: Loose) => ({ kind: m.kind, onByDefault: m.onByDefault, ...(m.url ? { url: m.url } : {}), ...(m.officeHours ? { officeHours: m.officeHours } : {}), ...(m.paymentAccountId ? { paymentAccountId: m.paymentAccountId } : {}) }));
    expect((await w.put(kept, set.version)).status).toBe(200);
    expect(await reasonOf(await remind(h, w, { payMethodIds: [ids.CASH] }))).toEqual({ status: 422, reason: 'PAY_METHOD_UNKNOWN' });
    // Another printed account: the bank transfer must be turned on again.
    expect((await h.app.request('/v1/payment-accounts', json({ ...PRINTED, accountNumber: '991234', iban: null }, { ...w.on, ...idem() }))).status).toBe(201);
    expect(await reasonOf(await remind(h, w, { payMethodIds: [ids.BANK_TRANSFER] }))).toEqual({ status: 409, reason: 'BANK_SHARE_NOT_CONFIRMED' });
  });

  it('Undo within ten seconds puts the link’s ways, window and language back', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    await owed(h, w);
    const link = await liveLink(h, w);
    const before = await h.store.statementLinks.getById(w.profileId, link.id);
    expect(before?.payMethodIds ?? null).toBeNull();
    const first = await read(await remind(h, w, { payMethodIds: [ids.PHONE], language: 'he' }));
    const afterFirst = await h.store.statementLinks.getById(w.profileId, link.id);
    expect(afterFirst).toMatchObject({ payMethodIds: [ids.PHONE], language: 'he', payDetailsUntil: payDetailsUntilFrom(h.now()) });
    expect((await h.app.request(`/v1/customer-reminders/${first.id}/undo`, json({}, w.on))).status).toBe(204);
    const back = await h.store.statementLinks.getById(w.profileId, link.id);
    expect(back?.payMethodIds ?? null).toBeNull();
    expect(back?.payDetailsUntil ?? null).toBeNull();
    expect(back?.language).toBe('en');
    // A second send, then its Undo, returns to the first send's state, not to the original.
    await remind(h, w, { payMethodIds: [ids.PHONE], language: 'he' });
    h.setNow(new Date(h.now().getTime() + 5 * DAY));
    const second = await read(await remind(h, w, { payMethodIds: [ids.CASH], language: 'ar' }));
    expect((await h.app.request(`/v1/customer-reminders/${second.id}/undo`, json({}, w.on))).status).toBe(204);
    expect(await h.store.statementLinks.getById(w.profileId, link.id)).toMatchObject({ payMethodIds: [ids.PHONE], language: 'he' });
  });

  it('an accountant may not remind, with or without ways to pay', async () => {
    const h = harness();
    const w = await world(h);
    await fullSet(w);
    await owed(h, w);
    const acc = await shared(h, w.owner, w.profileId);
    const res = await h.app.request(`/v1/customers/${w.customerId}/reminders`, json({ currency: 'ILS', channel: 'copy', payMethodIds: [] }, { ...acc.on(w.profileId), ...idem() }));
    expect([403, 404]).toContain(res.status);
  });

  it('a statement send (the owner’s link call) does the same, and sets the language', async () => {
    const h = harness();
    const w = await world(h);
    const set = await fullSet(w);
    const ids = Object.fromEntries(set.methods.map((m: Loose) => [m.kind, m.id]));
    const link = await liveLink(h, w);
    const send = (body: Record<string, unknown>) => h.app.request(`/v1/customers/${w.customerId}/statement-links`, json({ currency: 'ILS', language: 'ar', ...body }, w.on));
    expect((await send({ payMethodIds: [ids.PHONE, ids.CASH] })).status).toBe(200);
    const page = await read(await view(h, link.token));
    expect(page.language).toBe('ar');
    expect(kinds(page)).toEqual(['PHONE', 'CASH']);
    expect((await send({})).status).toBe(200);
    expect(kinds(await read(await view(h, link.token)))).toEqual(['PHONE', 'CASH']);
    expect((await send({ payMethodIds: null })).status).toBe(200);
    expect(kinds(await read(await view(h, link.token)))).toHaveLength(5);
  });

  it('leaves links alone while the flag is off or on a personal profile', async () => {
    const h = harness({ on: false });
    const w = await world(h);
    await owed(h, w);
    const link = await liveLink(h, w);
    expect((await remind(h, w, { payMethodIds: [], language: 'he' })).status).toBe(201);
    expect((await draft(h, w)).payMethodIds).toBeUndefined();
    const stored = await h.store.statementLinks.getById(w.profileId, link.id);
    expect(stored?.payMethodIds ?? null).toBeNull();
    expect(stored?.language).toBe('en');
    expect(h.events.events.find((e) => e.name === 'customer_reminded')?.properties.has_pay_methods).toBe(false);
  });
});
