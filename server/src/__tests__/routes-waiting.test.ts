import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { DAY, accountantHarness, businessOf, idem, json, person, read, setIssuesElsewhere, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2542 (ADR-758): GET /v1/waiting and GET /v1/clients/waiting. The clock is 2026-11-06 09:00 UTC. What each source
 * counts is the count of the list it stands for; what a role can't open is neither shown nor counted.
 */
const waiting = async (h: AccountantHarness, who: Person, profileId: string): Promise<Loose> => {
  const res = await h.app.request('/v1/waiting', { headers: who.on(profileId) });
  expect(res.status).toBe(200);
  return read(res);
};
const desk = async (h: AccountantHarness, who: Person): Promise<Loose> => {
  const res = await h.app.request('/v1/clients/waiting', { headers: who.auth });
  expect(res.status).toBe(200);
  return read(res);
};
const sources = (body: Loose): string[] => body.groups.map((g: Loose) => g.source);
const group = (body: Loose, source: string): Loose => body.groups.find((g: Loose) => g.source === source);

const post = (h: AccountantHarness, who: Person, profileId: string, path: string, body: unknown) => h.app.request(path, json(body, { ...who.on(profileId), ...idem() }));

async function setup(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
    reviewInbox: true,
    cheques: true,
    invoicingForAll: true,
    accountantMessages: true,
    documentInquiries: true,
    ...over,
  });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  return { h, owner, profileId };
}

async function member(h: AccountantHarness, profileId: string, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER'): Promise<Person> {
  const who = await person(h);
  await h.store.memberships.grant(who.userId, profileId, h.now());
  await reroleMember(h.store, who.userId, profileId, role);
  return who;
}

async function toReview(h: AccountantHarness, profileId: string, userId: string): Promise<string> {
  const r = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-11-06', suggested: null, uploadedByUserId: userId, requestId: null }, h.now());
  await h.store.expenseReceipts.complete(profileId, r.id, h.now());
  return r.id;
}

async function billOn(h: AccountantHarness, who: Person, profileId: string, vendor: string, dueDate: string): Promise<string> {
  const res = await post(h, who, profileId, '/v1/bills', { vendor, currency: 'ILS', amount: '117.00', issueDate: '2026-11-01', dueDate, title: 'Paper' });
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

/** An expense, left as the approval leaves it (firm approval itself is routes-expense-approval.test.ts's). */
async function expenseIn(h: AccountantHarness, profileId: string, by: Person, approval: 'PENDING' | 'REJECTED', title: string): Promise<string> {
  const res = await post(h, by, profileId, '/v1/expenses', { amount: '45.00', currency: 'ILS', occurredOn: '2026-11-02', title });
  expect(res.status).toBe(201);
  const id = (await read(res)).id as string;
  const e = (await h.store.expenses.getById(profileId, id))!;
  await h.store.expenses.update(profileId, id, e.version, { approval, ...(approval === 'REJECTED' ? { rejectionReason: 'No receipt' } : {}) }, h.now());
  return id;
}

async function intakeOn(h: AccountantHarness, profileId: string, classifiedAs: 'CHEQUE_RECEIVED' | 'UNSORTED' | 'CHEQUE_ISSUED') {
  const f = (value: string) => ({ value, confidence: 0.95 });
  const file = await h.store.attachments.create({ organizationId: profileId, kind: 'OTHER', filename: 'c.pdf', mimeType: 'application/pdf', sizeBytes: 4, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null }, h.now());
  const { record } = await h.store.chequeIntakes.create(
    { organizationId: profileId, receiptId: null, inboundEmailId: null, classifiedAs, fields: { number: f('0012'), amountMinor: f('125000'), currency: f('ILS'), date: f('2027-01-15'), drawerName: f('Haddad Trading') }, directionScore: 0, paymentAccountId: null, customerId: null, receivableId: null, imageFileId: file.id, readId: randomUUID(), receivedOn: '2026-11-05' },
    h.now(),
  );
  return record;
}

const say = async (h: AccountantHarness, profileId: string, accountant: Person, kind: 'accountant' | 'document_inquiry', by: 'accountant' | 'person' = 'accountant') => {
  const thread = await h.store.support.createConversation({ kind, organizationId: profileId, counterpartyUserId: accountant.userId, ...(kind === 'document_inquiry' ? { subjectType: 'expense' as const, subjectId: randomUUID() } : {}), locale: 'en', channel: 'web', at: h.now() });
  await h.store.support.appendConversationMessage({ threadId: thread.id, message: { authorKind: by, authorUserId: null, authorName: 'Abeer', kind: 'message', body: 'Hello', draftUsed: false, createdAt: h.now() }, writerUserId: null });
  return thread.id;
};

describe('GET /v1/waiting: what an owner sees', () => {
  it('is empty and says so when nothing waits', async () => {
    const { h, owner, profileId } = await setup();
    const res = await h.app.request('/v1/waiting', { headers: owner.on(profileId) });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await read(res)).toEqual({ status: 'ok', failed: [], total: 0, groups: [], generatedAt: T0.toISOString() });
  });

  it('gathers the lists under their filters, and total is the sum of the counts', async () => {
    const { h, owner, profileId } = await setup();
    const receipt = await toReview(h, profileId, owner.userId);
    const cheque = await intakeOn(h, profileId, 'CHEQUE_RECEIVED');
    await intakeOn(h, profileId, 'CHEQUE_ISSUED');
    const bill = await billOn(h, owner, profileId, 'Al-Quds Stationery', '2026-11-10');
    await billOn(h, owner, profileId, 'Much later', '2026-12-30');
    const accountant = await shared(h, owner, profileId);
    const thread = await say(h, profileId, accountant, 'accountant');
    const inquiry = await say(h, profileId, accountant, 'document_inquiry');

    const body = await waiting(h, owner, profileId);
    expect(body.groups.map((g: Loose) => [g.filter, g.source, g.count])).toEqual([
      ['CHECK', 'review', 1],
      ['CHECK', 'cheque_intake', 1],
      ['PAY', 'bill', 1],
      ['MESSAGES', 'conversation', 1],
      ['MESSAGES', 'inquiry', 1],
    ]);
    expect(body.total).toBe(5);
    expect(group(body, 'review').items[0]).toMatchObject({ id: `review:receipt:${receipt}`, action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: `receipt:${receipt}` }, client: null });
    expect(group(body, 'cheque_intake').items[0]).toMatchObject({ opens: { kind: 'CHEQUE_INTAKE', id: cheque.id }, party: 'Haddad Trading', number: '0012', amountMinor: '125000', currency: 'ILS', dueOn: '2027-01-15' });
    expect(group(body, 'bill').items[0]).toMatchObject({ action: 'PAY', opens: { kind: 'BILL', id: bill }, party: 'Al-Quds Stationery', amountMinor: '11700', currency: 'ILS', dueOn: '2026-11-10' });
    expect(group(body, 'conversation').items[0]).toMatchObject({ action: 'ANSWER', opens: { kind: 'THREAD', id: thread }, party: 'Abeer', count: 1 });
    expect(group(body, 'inquiry').items[0].opens.id).toBe(inquiry);
  });

  it('a new source never changes what /v1/review and its counts answer', async () => {
    const { h, owner, profileId } = await setup();
    await toReview(h, profileId, owner.userId);
    await intakeOn(h, profileId, 'CHEQUE_RECEIVED');
    await billOn(h, owner, profileId, 'Al-Quds Stationery', '2026-11-10');
    const counts = await read(await h.app.request('/v1/review/counts', { headers: owner.on(profileId) }));
    expect(counts.total).toBe(1);
    const body = await waiting(h, owner, profileId);
    expect(group(body, 'review').count).toBe(counts.total);
    expect(body.total).toBe(3);
  });

  it('counts past the rows it carries, and never by what fits', async () => {
    const { h, owner, profileId } = await setup();
    for (let i = 0; i < 53; i++) await toReview(h, profileId, owner.userId);
    const g = group(await waiting(h, owner, profileId), 'review');
    expect(g.count).toBe(53);
    expect(g.items).toHaveLength(50);
  });

  it('cheques: one in hand is deposited, by its date; one far ahead does not wait', async () => {
    const { h, owner, profileId } = await setup();
    const cheque = async (maturityOn: string, number: string) => {
      const res = await post(h, owner, profileId, '/v1/income', { kind: 'received', amount: '50.00', currency: 'ILS', occurredOn: '2026-11-01', method: 'CHEQUE', cheque: { number, bankCode: '12', branch: '345', account: '123456', maturityOn } });
      expect(res.status).toBe(201);
    };
    await cheque('2026-11-08', '00001');
    await cheque('2026-12-20', '00002');
    const g = group(await waiting(h, owner, profileId), 'cheque_in');
    expect(g).toMatchObject({ filter: 'PAY', count: 1 });
    expect(g.items[0]).toMatchObject({ action: 'DEPOSIT', number: '00001', dueOn: '2026-11-08', amountMinor: '5000' });
  });

  it('income with no document waits as To issue, and as To attach where the business issues elsewhere', async () => {
    const { h, owner, profileId } = await setup();
    const customer = (await read(await post(h, owner, profileId, '/v1/customers', { name: 'Amal' }))).id;
    expect((await post(h, owner, profileId, '/v1/income', { kind: 'received', amount: '500.00', currency: 'ILS', occurredOn: '2026-11-01', customerId: customer })).status).toBe(201);
    const listed = async () => (await read(await h.app.request('/v1/documents-due/count', { headers: owner.on(profileId) }))).total;
    const here = await waiting(h, owner, profileId);
    expect(group(here, 'to_issue')).toMatchObject({ filter: 'DOCUMENTS', count: await listed() });
    expect(group(here, 'to_issue').items[0]).toMatchObject({ action: 'INVOICE', party: 'Amal', amountMinor: '50000', opens: { kind: 'DUE_ENTRY', params: { entry: 'received' } } });
    await setIssuesElsewhere(h, owner, profileId, true);
    const elsewhere = await waiting(h, owner, profileId);
    expect(sources(elsewhere)).not.toContain('to_issue');
    expect(group(elsewhere, 'to_attach').items[0]).toMatchObject({ action: 'ATTACH', party: 'Amal' });
  });

  it('a source that fails is named and the rest stand', async () => {
    const { h, owner, profileId } = await setup();
    await toReview(h, profileId, owner.userId);
    h.store.bills.list = async () => {
      throw new Error('bills store down');
    };
    const body = await waiting(h, owner, profileId);
    expect(body).toMatchObject({ status: 'partial', failed: [{ source: 'bill', filter: 'PAY' }], total: 1 });
    expect(sources(body)).toEqual(['review']);
  });

  it('a personal profile has its own review and its books check findings, and nothing more (MUT-2678)', async () => {
    const { h, owner } = await setup({ booksCheck: { fx: null } });
    await toReview(h, owner.personalId, owner.userId);
    expect(sources(await waiting(h, owner, owner.personalId))).toEqual(['review']);
    // An expense with no category is a finding.
    expect((await post(h, owner, owner.personalId, '/v1/expenses', { amount: '45.00', currency: 'ILS', occurredOn: '2026-11-02', title: 'Lunch' })).status).toBe(201);
    expect((await h.app.request('/v1/books-check/runs', { method: 'POST', headers: owner.on(owner.personalId) })).status).toBe(201);
    const body = await waiting(h, owner, owner.personalId);
    expect(sources(body)).toEqual(['review', 'books_check']);
    const g = group(body, 'books_check');
    expect(g.count).toBeGreaterThan(0);
    expect(g).toMatchObject({ filter: 'CHECK', items: [{ action: 'OPEN', opens: { kind: 'BOOKS_CHECK', id: 'latest' }, count: g.count, party: null }] });
  });
});

describe('GET /v1/waiting: who sees what', () => {
  it('approvals: the owner and the bookkeeper decide; a submitter gets only what came back to them, with the reason', async () => {
    const { h, owner, profileId } = await setup();
    const submitter = await member(h, profileId, 'SUBMITTER');
    const other = await member(h, profileId, 'SUBMITTER');
    const bookkeeper = await member(h, profileId, 'BOOKKEEPER');
    const pending = await expenseIn(h, profileId, submitter, 'PENDING', 'Taxi');
    const back = await expenseIn(h, profileId, submitter, 'REJECTED', 'Lunch');
    await expenseIn(h, profileId, other, 'REJECTED', 'Not theirs');
    await billOn(h, owner, profileId, 'Al-Quds Stationery', '2026-11-10');
    await toReview(h, profileId, owner.userId);

    for (const who of [owner, bookkeeper]) {
      const g = group(await waiting(h, who, profileId), 'expense_approval');
      expect(g).toMatchObject({ filter: 'APPROVE', count: 1 });
      expect(g.items[0]).toMatchObject({ action: 'APPROVE', opens: { kind: 'EXPENSE', id: pending } });
    }
    const theirs = await waiting(h, submitter, profileId);
    expect(theirs.groups).toHaveLength(1);
    expect(theirs).toMatchObject({ total: 1, groups: [{ source: 'sent_back', filter: 'CHECK', count: 1, items: [{ action: 'FIX', note: 'No receipt', opens: { kind: 'EXPENSE', id: back } }] }] });
  });

  it('a bookkeeper never sees or counts the owner’s conversations and requests', async () => {
    const { h, owner, profileId } = await setup();
    const accountant = await shared(h, owner, profileId);
    await say(h, profileId, accountant, 'accountant');
    const bookkeeper = await member(h, profileId, 'BOOKKEEPER');
    expect((await waiting(h, owner, profileId)).total).toBe(1);
    expect(await waiting(h, bookkeeper, profileId)).toMatchObject({ total: 0, groups: [] });
  });

  it('403 for an accountant on the client’s profile, 404 for a stranger, 401 signed out', async () => {
    const { h, owner, profileId } = await setup();
    const accountant = await shared(h, owner, profileId);
    expect((await h.app.request('/v1/waiting', { headers: accountant.on(profileId) })).status).toBe(403);
    expect((await h.app.request('/v1/waiting', { headers: (await person(h)).on(profileId) })).status).toBe(404);
    expect((await h.app.request('/v1/waiting')).status).toBe(401);
  });

  it('switches off: no cheques, no review, no messages', async () => {
    const { h, owner, profileId } = await setup({ cheques: false, reviewInbox: false, accountantMessages: false, documentInquiries: false });
    await toReview(h, profileId, owner.userId);
    await intakeOn(h, profileId, 'CHEQUE_RECEIVED');
    const accountant = await shared(h, owner, profileId);
    await say(h, profileId, accountant, 'accountant');
    expect(await waiting(h, owner, profileId)).toMatchObject({ status: 'ok', total: 0, groups: [] });
  });
});

describe('GET /v1/clients/waiting', () => {
  const PERIOD = '2026-B5';
  const announce = (h: AccountantHarness, profileId: string) => h.store.vatPeriods.announce({ organizationId: profileId, periodKey: PERIOD, at: h.now(), followUpDueAt: new Date(h.now().getTime() + 5 * DAY) });

  it('404 while accountant access is off; empty for a person with no clients', async () => {
    const off = await setup({ accountantAccess: false });
    expect((await off.h.app.request('/v1/clients/waiting', { headers: off.owner.auth })).status).toBe(404);
    const on = await setup();
    expect(await desk(on.h, on.owner)).toMatchObject({ status: 'ok', total: 0, groups: [] });
  });

  it('unread client messages, each with whose it is; an answered one goes', async () => {
    const { h, owner, profileId } = await setup();
    const accountant = await shared(h, owner, profileId);
    const thread = await say(h, profileId, accountant, 'accountant', 'person');
    const body = await desk(h, accountant);
    expect(group(body, 'conversation')).toMatchObject({ filter: 'MESSAGES', count: 1, items: [{ action: 'ANSWER', opens: { kind: 'THREAD', id: thread }, client: { profileId, name: 'Haddad Studio' } }] });
    await h.store.support.markRead({ threadId: thread, userId: accountant.userId, at: new Date(h.now().getTime() + 1000) });
    expect((await desk(h, accountant)).total).toBe(0);
  });

  it('VAT: a client who is done is opened, one due within a week is asked, one asked already waits on them', async () => {
    const { h, owner, profileId } = await setup({ vatPeriodReminders: true });
    const accountant = await shared(h, owner, profileId);
    await announce(h, profileId);
    // Due 15 November: on the 6th it is nine days off.
    expect(sources(await desk(h, accountant))).not.toContain('vat_missing');
    h.setNow(new Date('2026-11-09T09:00:00Z'));
    const asked = group(await desk(h, accountant), 'vat_missing');
    expect(asked).toMatchObject({ filter: 'VAT', count: 1, items: [{ action: 'ASK', opens: { kind: 'VAT_PERIOD', id: PERIOD }, dueOn: '2026-11-15', period: { kind: 'BIMONTHLY', firstMonth: 9, lastMonth: 10 }, client: { profileId } }] });
    expect((await h.app.request(`/v1/profiles/${profileId}/vat-periods/${PERIOD}/done`, json({}, owner.auth))).status).toBe(200);
    const done = await desk(h, accountant);
    expect(sources(done)).toEqual(['vat_ready']);
    expect(done.groups[0].items[0]).toMatchObject({ action: 'OPEN', client: { profileId } });
    expect((await h.app.request(`/v1/clients/${profileId}/vat-periods/${PERIOD}/review`, json({ decision: 'MORE_NEEDED', note: 'Two receipts' }, accountant.auth))).status).toBe(200);
    expect((await desk(h, accountant)).total).toBe(0);
  });

  it('MUT-2527: an older month handed over late waits too, the first sent first, and leaves once taken', async () => {
    const { h, owner, profileId } = await setup({ vatPeriodReminders: true });
    const accountant = await shared(h, owner, profileId);
    await h.store.vatPeriods.announce({ organizationId: profileId, periodKey: '2026-B2', at: new Date('2026-05-01T00:00:00Z'), followUpDueAt: null });
    await announce(h, profileId);
    const done = (key: string) => h.app.request(`/v1/profiles/${profileId}/vat-periods/${key}/done`, json({}, owner.auth));
    expect((await done(PERIOD)).status).toBe(200);
    h.setNow(new Date(h.now().getTime() + 60_000));
    expect((await done('2026-B2')).status).toBe(200);
    const ready = group(await desk(h, accountant), 'vat_ready');
    expect(ready.count).toBe(2);
    expect(ready.items.map((i: Loose) => [i.opens.id, i.period.firstMonth])).toEqual([[PERIOD, 9], ['2026-B2', 3]]);
    expect((await h.app.request(`/v1/clients/${profileId}/vat-periods/2026-B2/review`, json({ decision: 'CONFIRMED' }, accountant.auth))).status).toBe(200);
    expect(group(await desk(h, accountant), 'vat_ready').items.map((i: Loose) => i.opens.id)).toEqual([PERIOD]);
  });

  it('nothing of a client who ended the access, of another accountant’s, or of one never shared', async () => {
    const { h, owner, profileId } = await setup({ vatPeriodReminders: true });
    const accountant = await shared(h, owner, profileId);
    const elsewhere = await businessOf(h, owner, 'Not shared');
    h.setNow(new Date('2026-11-12T09:00:00Z'));
    await announce(h, profileId);
    await announce(h, elsewhere);
    await say(h, profileId, accountant, 'accountant', 'person');
    const before = await desk(h, accountant);
    expect(before.total).toBe(2);
    expect(JSON.stringify(before)).not.toContain(elsewhere);
    expect((await desk(h, await shared(h, owner, elsewhere))).groups.map((g: Loose) => g.items[0].client.profileId)).toEqual([elsewhere]);
    const grant = (await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }))).items[0].id;
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grant}`, { method: 'DELETE', headers: owner.auth })).status).toBeLessThan(300);
    expect(await desk(h, accountant)).toMatchObject({ total: 0, groups: [] });
  });

  it('held invoices across clients, only where the Tax Authority is connected', async () => {
    const hold = (profileId: string, requestKey: string) => ({ organizationId: profileId, requestKey, docType: 'TAX_INVOICE', currency: 'ILS', documentDate: '2026-11-05', grossMinor: 708_000n, customerName: 'Acme', message: 'held', requestedByUserId: null });
    const off = await setup();
    const offAccountant = await shared(off.h, off.owner, off.profileId);
    await off.h.store.issuing.saveAllocationHold(hold(off.profileId, 'k1'), off.h.now());
    expect((await desk(off.h, offAccountant)).total).toBe(0);
    const { FakeTaxAuthority } = await import('../jurisdictions/il/tax-authority/__tests__/fake-client.js');
    const { TokenBox } = await import('../jurisdictions/il/tax-authority/token-box.js');
    const { h, owner, profileId } = await setup({ taxAuthority: { client: new FakeTaxAuthority(), box: new TokenBox('route-test-secret-with-at-least-32-characters'), stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 } });
    const accountant = await shared(h, owner, profileId);
    await h.store.issuing.saveAllocationHold(hold(profileId, 'k1'), h.now());
    expect(group(await desk(h, accountant), 'allocation_hold')).toMatchObject({ filter: 'DOCUMENTS', count: 1, items: [{ action: 'DECIDE', party: 'Acme', amountMinor: '708000', currency: 'ILS', client: { profileId } }] });
    await h.store.issuing.decideAllocationHold({ organizationId: profileId, requestKey: 'k1', from: ['HELD'], to: 'CONTINUE_APPROVED', decision: { byUserId: accountant.userId, via: 'ACCOUNTANT' }, at: h.now() });
    expect((await desk(h, accountant)).total).toBe(0);
  });

  it('a customer they created whose link ran out: resend it', async () => {
    const { h } = await setup({ accountantProvisioning: true });
    const accountant = await person(h, { sharing: false });
    await h.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
    const made = await h.app.request('/v1/accountant/customers', json({ email: `o${randomUUID().slice(0, 8)}@cafe-nour.ps`, displayName: 'Nour', profileName: 'Café Nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'ar' }, { ...accountant.auth, ...idem() }));
    expect(made.status).toBe(201);
    expect(sources(await desk(h, accountant))).not.toContain('client_invite');
    h.setNow(new Date(T0.getTime() + 60 * DAY));
    const listed = (await read(await h.app.request('/v1/accountant/customers', { headers: accountant.auth }))).items.filter((c: Loose) => c.state === 'link_expired');
    expect(listed).toHaveLength(1);
    expect(group(await desk(h, accountant), 'client_invite')).toMatchObject({ filter: 'CLIENTS', count: 1, items: [{ action: 'RESEND', party: 'Café Nour' }] });
  });

  it('a source that fails is named', async () => {
    const { h, owner, profileId } = await setup();
    const accountant = await shared(h, owner, profileId);
    h.store.support.listForAccountant = async () => {
      throw new Error('down');
    };
    expect(await desk(h, accountant)).toMatchObject({ status: 'partial', failed: [{ source: 'conversation', filter: 'MESSAGES' }] });
  });
});
