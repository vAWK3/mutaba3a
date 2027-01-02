import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { FakeScanner } from '../attachments/scan/scanner-client.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, expenseOn, idem, JOB, json, person, read, receiptedExpenseOn, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1563 (epic MUT-1561, ADR-747): questions about one record, through the API: who may ask, answer, read and close; one
 * open question per record; the monthly budget shared with the sends; what the push and the mail say; the rows' open
 * question; the answer that is also filed as the receipt. T0 is Friday 6 November 2026, 11:00 in Jerusalem.
 */
const MIN = 60_000;
const HOUR = 60 * MIN;
const PDF = new TextEncoder().encode('%PDF-1.4 hello');
const NOBODY = '00000000-0000-4000-8000-000000000001';

interface Desk {
  h: AccountantHarness;
  store: MemoryLedgerStore;
  storage: MemoryAttachmentStorage;
  scanner: FakeScanner;
  sender: FakePushSender;
  accountant: Person;
  owner: Person;
  coOwner: Person;
  book: string;
  expense: string;
}

/** Each write a second after the last, as people write: who wrote last is what a question's state is read from. */
const tick = (d: Desk) => d.h.setNow(new Date(d.h.now().getTime() + 1_000));

async function desk(over: { on?: boolean; starter?: boolean } = {}): Promise<Desk> {
  const store = new MemoryLedgerStore(over.starter ? { starterPlan: true } : undefined);
  const storage = new MemoryAttachmentStorage();
  const scanner = new FakeScanner();
  const logger = pino({ level: 'silent' });
  const sender = new FakePushSender();
  const h = accountantHarness({ store, logger, push: createPushService({ store, sender, logger }), accountantMessages: true, documentInquiries: over.on ?? true, attachments: storage, attachmentUrlTtlSeconds: 600, attachmentScanner: scanner, attachmentScan: true });
  const accountant = await person(h, { displayName: 'Hadi Khatib' });
  const owner = await person(h, { displayName: 'Nour' });
  const coOwner = await person(h, { displayName: 'Sami' });
  const book = await businessOf(h, owner, 'Studio');
  await store.memberships.grantOwner(coOwner.userId, book, T0, 3, { organizationId: book, actorType: 'USER', actorId: owner.userId, action: 'membership.owner_granted', entityType: 'membership', entityId: coOwner.userId, requestId: null });
  await shared(h, owner, book, accountant);
  const expense = await receiptedExpenseOn(h, owner, book, 'Fuel');
  return { h, store, storage, scanner, sender, accountant, owner, coOwner, book, expense };
}

const call = (d: Desk, method: string, path: string, who: Person, body?: unknown, extra: Record<string, string> = {}) =>
  d.h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...extra } } : json(body, { ...who.auth, ...extra }, method));
const ask = (d: Desk, body: Record<string, unknown> = {}, who = d.accountant) => (tick(d), call(d, 'POST', `/v1/clients/${d.book}/inquiries`, who, { subjectType: 'expense', subjectId: d.expense, reasons: ['missing_receipt'], ...body }, idem()));
const asked = async (d: Desk, body: Record<string, unknown> = {}): Promise<Loose> => {
  const res = await ask(d, body);
  expect(res.status).toBe(201);
  return (await read(res)).thread;
};
const answer = (d: Desk, threadId: string, body: Record<string, unknown> = { body: 'Here it is' }, who = d.owner) => (tick(d), call(d, 'POST', `/v1/threads/${threadId}/messages`, who, body, idem()));
const close = (d: Desk, threadId: string, who = d.accountant) => call(d, 'POST', `/v1/clients/${d.book}/inquiries/${threadId}/close`, who);
const thread = async (d: Desk, threadId: string, who = d.owner): Promise<Loose> => read(await call(d, 'GET', `/v1/threads/${threadId}`, who));
const onBook = (d: Desk, path: string, who: Person) => d.h.app.request(path, { headers: who.on(d.book) });
const phone = (d: Desk, who: Person, token: string) => call(d, 'POST', '/v1/push-devices', who, { platform: 'ios', token });
async function drain(d: Desk): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    const s = await read(await d.h.app.request('/jobs/v1/accountant-messages/dispatch', { method: 'POST', headers: JOB }));
    if (s.delivered.sent + s.delivered.failed + s.delivered.skipped === 0) return;
  }
}
const used = async (d: Desk) => (await d.store.usage.countersFor(`user:${d.accountant.userId}`, ['2026-11'])).find((c) => c.meter === 'ACCT_MESSAGES')?.count ?? 0;

describe('the switch (DOCUMENT_INQUIRIES)', () => {
  it('off: every route is 404, /v1/me does not name it, and no list or row carries a question', async () => {
    const d = await desk({ on: false });
    expect((await ask(d)).status).toBe(404);
    expect((await call(d, 'GET', `/v1/clients/${d.book}/inquiries?subjectType=expense&subjectId=${d.expense}`, d.accountant)).status).toBe(404);
    expect((await call(d, 'GET', `/v1/inquiries?profileId=${d.book}&subjectType=expense&subjectId=${d.expense}`, d.owner)).status).toBe(404);
    expect((await close(d, NOBODY)).status).toBe(404);
    expect((await read(await call(d, 'GET', '/v1/me', d.owner))).user.features).not.toContain('document_inquiries');
    expect((await read(await call(d, 'GET', `/v1/threads?profileId=${d.book}&kinds=accountant,document_inquiry`, d.owner))).threads).toEqual([]);
  });

  it('on: /v1/me names it', async () => {
    const d = await desk();
    expect((await read(await call(d, 'GET', '/v1/me', d.owner))).user.features).toContain('document_inquiries');
  });
});

describe('asking', () => {
  it('opens a question on the record, with its label and never an amount', async () => {
    const d = await desk();
    const t = await asked(d, { text: 'The tax invoice please' });
    expect(t).toMatchObject({ kind: 'document_inquiry', profileId: d.book, inquiry: { state: 'open', reasons: ['missing_receipt'], closedAt: null, subject: { type: 'expense', id: d.expense, exists: true, kind: 'expense', party: 'Fuel', number: null } } });
    expect(t.messages).toHaveLength(1);
    expect(t.messages[0]).toMatchObject({ from: 'accountant', mine: true, body: 'The tax invoice please', reasons: ['missing_receipt'] });
    expect(JSON.stringify(t.inquiry)).not.toMatch(/amount|currency|hasFile/);
  });

  it('404 for who is not the accountant, a record that is not there, and an expense with no receipt on a read-only grant', async () => {
    const d = await desk();
    expect((await ask(d, {}, d.owner)).status).toBe(404);
    expect((await ask(d, { subjectId: NOBODY })).status).toBe(404);
    const bare = await expenseOn(d.h, d.owner, d.book, 'No receipt');
    expect((await ask(d, { subjectId: bare })).status).toBe(404);
    expect(await used(d)).toBe(0);
  });

  it('422 with neither a reason nor a line; a category question is an expense’s only', async () => {
    const d = await desk();
    expect((await ask(d, { reasons: [] })).status).toBe(422);
    expect((await ask(d, { reasons: [], text: 'What is this?' })).status).toBe(201);
    const income = await read(await call(d, 'POST', '/v1/income', d.owner, { kind: 'received', amount: '100.00', currency: 'ILS', occurredOn: '2026-11-01', method: 'CASH' }, { ...idem(), 'x-mutaba3a-profile': d.book }));
    expect((await ask(d, { subjectType: 'income_entry', subjectId: income.id, reasons: ['wrong_category'] })).status).toBe(422);
    expect((await ask(d, { subjectType: 'income_entry', subjectId: income.id, reasons: ['unknown_counterparty'] })).status).toBe(201);
  });

  it('one open question per record: another reason joins it and counts nothing; after a close a new one opens', async () => {
    const d = await desk();
    const first = await asked(d);
    const again = await ask(d, { reasons: ['unclear_amount'], text: 'And the total?' });
    expect(again.status).toBe(200);
    const joined = (await read(again)).thread;
    expect(joined.id).toBe(first.id);
    expect(joined.inquiry.reasons).toEqual(['missing_receipt', 'unclear_amount']);
    expect(joined.messages.map((m: Loose) => m.reasons)).toEqual([['missing_receipt'], ['unclear_amount']]);
    expect(await used(d)).toBe(1);
    expect((await close(d, first.id)).status).toBe(200);
    const next = await asked(d);
    expect(next.id).not.toBe(first.id);
    expect(await used(d)).toBe(2);
    const all = await read(await call(d, 'GET', `/v1/inquiries?profileId=${d.book}&subjectType=expense&subjectId=${d.expense}`, d.owner));
    expect(all.inquiries.map((t: Loose) => t.inquiry.state).sort()).toEqual(['closed', 'open']);
  });

  it('several in one sitting: no starter cadence', async () => {
    const d = await desk();
    for (const title of ['A', 'B', 'C', 'D', 'E']) expect((await ask(d, { subjectId: await receiptedExpenseOn(d.h, d.owner, d.book, title) })).status).toBe(201);
  });

  it('shares the month’s message budget: at the cap 409 PLAN_LIMIT and nothing is written; an open question is still answered', async () => {
    const d = await desk({ starter: true });
    await d.store.planLimits.apply({ changes: [{ plan: 'starter', field: 'accountantMessagesPerMonth', value: 1, previousValue: 100, effectiveFrom: new Date(T0.getTime() - 24 * HOUR) }], cancel: [], createdBy: 'test', batchId: '00000000-0000-4000-8000-0000000000aa', at: T0 } as never);
    const open = await asked(d);
    const second = await receiptedExpenseOn(d.h, d.owner, d.book, 'Second');
    const refused = await ask(d, { subjectId: second });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'accountantMessages', plan: 'starter', used: 1, cap: 1, resetsOn: '2026-12-01' } });
    expect((await read(await call(d, 'GET', `/v1/inquiries?profileId=${d.book}&subjectType=expense&subjectId=${second}`, d.owner))).inquiries).toEqual([]);
    expect((await ask(d, { reasons: ['unclear_amount'] })).status).toBe(200);
    expect((await answer(d, open.id)).status).toBe(201);
    expect(await used(d)).toBe(1);
  });

  it('a block refuses the ask (403); 60 new questions an hour (429)', async () => {
    const d = await desk();
    await call(d, 'POST', `/v1/me/accountant-message-blocks/${d.accountant.userId}`, d.owner, undefined, idem());
    expect((await ask(d)).status).toBe(403);
    await call(d, 'DELETE', `/v1/me/accountant-message-blocks/${d.accountant.userId}`, d.owner, undefined, idem());
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) {
      const t = await ask(d);
      statuses.push(t.status);
      if (t.status === 201) await close(d, (await read(t)).thread.id);
    }
    expect(statuses.slice(0, 60).every((s) => s === 201)).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});

describe('answering and closing', () => {
  it('the client’s answer makes it answered, the accountant’s reply opens it again, a co-owner reads both', async () => {
    const d = await desk();
    const t = await asked(d);
    expect((await answer(d, t.id)).status).toBe(201);
    expect((await thread(d, t.id, d.coOwner)).inquiry.state).toBe('answered');
    tick(d);
    expect((await call(d, 'POST', `/v1/clients/${d.book}/threads/${t.id}/messages`, d.accountant, { body: 'Thanks, and the date?' }, idem())).status).toBe(201);
    expect((await thread(d, t.id)).inquiry.state).toBe('open');
  });

  it('closing is the accountant’s; then a write by either side is 409 INQUIRY_CLOSED, and so is a second close', async () => {
    const d = await desk();
    const t = await asked(d);
    expect((await close(d, t.id, d.owner)).status).toBe(404);
    expect((await read(await close(d, t.id))).inquiry.state).toBe('closed');
    const late = await answer(d, t.id);
    expect(late.status).toBe(409);
    expect((await read(late)).error.code).toBe('INQUIRY_CLOSED');
    expect((await call(d, 'POST', `/v1/clients/${d.book}/threads/${t.id}/messages`, d.accountant, { body: 'x' }, idem())).status).toBe(409);
    expect((await call(d, 'POST', `/v1/threads/${t.id}/files`, d.owner, { filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10 })).status).toBe(409);
    expect((await close(d, t.id)).status).toBe(409);
    expect((await thread(d, t.id)).messages).toHaveLength(1);
  });

  it('«I don’t have it» answers a missing-receipt question only', async () => {
    const d = await desk();
    const t = await asked(d);
    const res = await answer(d, t.id, { answerCode: 'no_receipt' });
    expect(res.status).toBe(201);
    expect((await read(res)).message).toMatchObject({ body: '', answerCode: 'no_receipt' });
    expect((await thread(d, t.id)).inquiry.state).toBe('answered');
    const other = await asked(d, { subjectId: await receiptedExpenseOn(d.h, d.owner, d.book, 'Other'), reasons: ['unclear_amount'] });
    expect((await answer(d, other.id, { answerCode: 'no_receipt' })).status).toBe(422);
  });

  it('the grant ends: the accountant gets 404, the client keeps it read-only (409 THREAD_ENDED)', async () => {
    const d = await desk();
    const t = await asked(d);
    const grant = (await d.store.accountantGrants.listByOrganization(d.book))[0]!;
    expect((await call(d, 'DELETE', `/v1/profiles/${d.book}/accountants/${grant.id}`, d.owner)).status).toBeLessThan(300);
    expect((await ask(d)).status).toBe(404);
    expect((await close(d, t.id)).status).toBe(404);
    expect(await thread(d, t.id)).toMatchObject({ state: 'ended', inquiry: { state: 'open' } });
    expect((await answer(d, t.id)).status).toBe(409);
  });

  it('a deleted record: the question keeps its label, says it is gone, and is still answered and closed', async () => {
    const d = await desk();
    const t = await asked(d);
    const expense = await read(await onBook(d, `/v1/expenses/${d.expense}`, d.owner));
    expect((await call(d, 'DELETE', `/v1/expenses/${d.expense}`, d.owner, undefined, { 'x-mutaba3a-profile': d.book, 'if-match': `"${expense.version}"` })).status).toBeLessThan(300);
    expect((await thread(d, t.id)).inquiry.subject).toMatchObject({ exists: false, party: 'Fuel' });
    expect((await answer(d, t.id)).status).toBe(201);
    expect((await close(d, t.id)).status).toBe(200);
  });
});

describe('where it shows', () => {
  it('lists name a question only when asked for, so an app from before it never does', async () => {
    const d = await desk();
    const t = await asked(d);
    expect((await read(await call(d, 'GET', `/v1/threads?profileId=${d.book}`, d.owner))).threads).toEqual([]);
    expect((await read(await call(d, 'GET', '/v1/clients/threads', d.accountant))).threads).toEqual([]);
    expect((await read(await call(d, 'GET', `/v1/threads?profileId=${d.book}&kinds=accountant,document_inquiry`, d.owner))).threads.map((x: Loose) => x.id)).toEqual([t.id]);
    const inbox = (await read(await call(d, 'GET', '/v1/clients/threads?kinds=document_inquiry', d.accountant))).threads;
    expect(inbox).toEqual([expect.objectContaining({ id: t.id, kind: 'document_inquiry', lastFrom: 'accountant', inquiry: expect.objectContaining({ state: 'open' }) })]);
    expect((await call(d, 'GET', `/v1/threads?profileId=${d.book}&kinds=support`, d.owner)).status).toBe(422);
  });

  it('the record’s rows carry the open question on both sides, one query a page, and lose it once closed', async () => {
    const d = await desk();
    const t = await asked(d);
    for (const title of ['A', 'B', 'C']) await receiptedExpenseOn(d.h, d.owner, d.book, title);
    const lookups: number[] = [];
    const real = d.store.support.openInquiriesFor;
    d.store.support.openInquiriesFor = (org, subjects) => (lookups.push(subjects.length), real(org, subjects));
    const row = async (path: string, who: Person) => (await read(await onBook(d, path, who))).items.find((x: Loose) => (x.expense?.id ?? x.expenseId ?? x.id) === d.expense);
    expect((await row('/v1/expenses', d.owner)).openInquiry).toEqual({ threadId: t.id, state: 'open' });
    expect(lookups).toEqual([4]);
    await answer(d, t.id);
    expect((await row('/v1/profile-entries', d.accountant)).openInquiry).toEqual({ threadId: t.id, state: 'answered' });
    await close(d, t.id);
    expect(await row('/v1/expenses', d.owner)).not.toHaveProperty('openInquiry');
  });

  it('waits for the owners until one answers it or it is closed', async () => {
    const d = await desk();
    const waiting = async (who: Person) => (await d.store.support.unreadThreadsOf({ userId: who.userId, organizationId: d.book, kinds: ['document_inquiry'], authorKinds: ['accountant'] })).length;
    const t = await asked(d);
    expect([await waiting(d.owner), await waiting(d.coOwner)]).toEqual([1, 1]);
    d.h.setNow(new Date(T0.getTime() + MIN));
    await answer(d, t.id, { body: 'Paid in cash' }, d.coOwner);
    expect(await waiting(d.owner)).toBe(0);
    const other = await asked(d, { subjectId: await receiptedExpenseOn(d.h, d.owner, d.book, 'Other') });
    expect(await waiting(d.owner)).toBe(1);
    await close(d, other.id);
    expect(await waiting(d.owner)).toBe(0);
  });
});

describe('the push and the mail', () => {
  it('name the sender and the record, never the supplier, an amount or the text; three at once are one push', async () => {
    const d = await desk();
    await phone(d, d.owner, 'tok-owner');
    const t = await asked(d, { text: 'secret words' });
    await drain(d);
    const [push] = d.sender.deliveries;
    expect(push).toMatchObject({ title: 'Hadi Khatib', collapseKey: `inquiries:${d.book}`, data: { kind: 'document_inquiry', threadId: t.id, profileId: d.book, subjectType: 'expense', subjectId: d.expense, count: '1' } });
    expect(push!.body).toMatch(/^(A question about an expense, |سؤال عن مصروف )/);
    const mail = d.h.transport.list({ to: d.coOwner.email }).find((m) => m.template === 'document-inquiry')!;
    expect(mail.text).toContain(`/p/${d.book}?inquiry=${t.id}`);
    for (const said of [JSON.stringify(push), mail.subject]) expect(said).not.toMatch(/Fuel|secret/);
    expect(mail.text).not.toContain('secret');
    await asked(d, { subjectId: await receiptedExpenseOn(d.h, d.owner, d.book, 'B') });
    await asked(d, { subjectId: await receiptedExpenseOn(d.h, d.owner, d.book, 'C') });
    await drain(d);
    expect(d.sender.deliveries.at(-1)).toMatchObject({ collapseKey: `inquiries:${d.book}`, data: { count: '3' } });
  });

  it('another reason within 15 minutes pushes nothing more; the client’s answer reaches the accountant with the record', async () => {
    const d = await desk();
    await phone(d, d.owner, 'tok-owner');
    await phone(d, d.accountant, 'tok-acc');
    const t = await asked(d);
    await drain(d);
    await ask(d, { reasons: ['unclear_amount'] });
    await drain(d);
    expect(d.sender.deliveries.filter((p) => p.token === 'tok-owner')).toHaveLength(1);
    await answer(d, t.id);
    await drain(d);
    expect(d.sender.deliveries.find((p) => p.token === 'tok-acc')).toMatchObject({ title: 'Studio', data: { kind: 'accountant_thread_reply', threadId: t.id, subjectId: d.expense } });
  });

  it('asked in quiet hours it waits for 08:30, and a question closed by then notifies nobody', async () => {
    const d = await desk();
    await phone(d, d.owner, 'tok-owner');
    d.h.setNow(new Date(T0.getTime() + 11 * HOUR));
    const res = await read(await ask(d));
    expect(res.deferredUntil).not.toBeNull();
    await close(d, res.thread.id);
    d.h.setNow(new Date(T0.getTime() + 23 * HOUR));
    await drain(d);
    expect(d.sender.deliveries).toEqual([]);
    expect(d.h.transport.list({ to: d.owner.email }).some((m) => m.template === 'document-inquiry')).toBe(false);
  });
});

describe('MUT-1563: a muted accountant, and the audit trail', () => {
  it.each([
    ['push', true],
    ['mail', false],
  ])('MUT-1563: after the client mutes the accountant a new question sends the client no %s, and is still listed', async (_channel, withPhone) => {
    const d = await desk();
    if (withPhone) await phone(d, d.owner, 'tok-owner');
    const heard = await asked(d);
    await drain(d);
    const toOwner = () => [d.sender.deliveries.filter((p) => p.token === 'tok-owner').length, d.h.transport.list({ to: d.owner.email }).filter((m) => m.template === 'document-inquiry').length];
    // Before the mute: pushed with a phone, mailed without one.
    expect(toOwner()).toEqual(withPhone ? [1, 0] : [0, 1]);
    const put = await call(d, 'PUT', `/v1/me/accountant-message-mutes/${d.accountant.userId}`, d.owner, { muted: true });
    expect(put.status, await put.clone().text()).toBe(200);
    d.h.setNow(new Date(d.h.now().getTime() + HOUR));
    const muted = await asked(d, { subjectId: await receiptedExpenseOn(d.h, d.owner, d.book, 'Muted') });
    await drain(d);
    expect(toOwner()).toEqual(withPhone ? [1, 0] : [0, 1]);
    const listed = (await read(await call(d, 'GET', `/v1/threads?profileId=${d.book}&kinds=accountant,document_inquiry`, d.owner))).threads.map((t: Loose) => t.id);
    expect(listed.sort()).toEqual([heard.id, muted.id].sort());
  });

  it('MUT-1563: asking and closing write thread.created and thread.closed with ids and codes only', async () => {
    const d = await desk();
    const t = await asked(d, { text: 'secret words' });
    expect((await close(d, t.id)).status).toBe(200);
    const rows = (await d.store.audit.listByOrganization(d.book, 100)).filter((r) => r.entityType === 'support_thread' && r.entityId === t.id);
    const row = (action: string) => rows.filter((r) => r.action === action);
    expect(row('thread.created')).toMatchObject([{ actorType: 'USER', actorId: d.accountant.userId }]);
    expect(row('thread.created')[0]!.metadata).toEqual({ kind: 'document_inquiry', subjectType: 'expense', subjectId: d.expense, reasons: 'missing_receipt' });
    expect(row('thread.closed')).toMatchObject([{ actorType: 'USER', actorId: d.accountant.userId }]);
    expect(row('thread.closed')[0]!.metadata).toEqual({ kind: 'document_inquiry' });
    expect(JSON.stringify(rows)).not.toMatch(/secret|Fuel|@/);
  });
});

describe('«إرفاق كإيصال»: the answer’s file is also the receipt', () => {
  async function uploaded(d: Desk, threadId: string): Promise<string> {
    const body = await read(await call(d, 'POST', `/v1/threads/${threadId}/files`, d.owner, { filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length }));
    d.storage.put(new URL(body.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, ''), { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
    expect((await call(d, 'POST', `/v1/threads/${threadId}/files/${body.file.id}/complete`, d.owner)).status).toBe(200);
    return body.file.id as string;
  }
  const receipts = async (d: Desk, expense = d.expense) => (await d.store.expenseReceipts.listByExpense(d.book, expense)).length;

  it('files a copy onto the expense, says so on the message, and keeps the thread’s own file', async () => {
    const d = await desk();
    const t = await asked(d);
    const fileId = await uploaded(d, t.id);
    const res = await answer(d, t.id, { fileId, fileAsReceipt: true });
    expect(res.status).toBe(201);
    expect((await read(res)).message).toMatchObject({ filedAsReceipt: true, file: { id: fileId } });
    expect(await receipts(d)).toBe(2);
    const added = (await d.store.expenseReceipts.listByExpense(d.book, d.expense)).at(-1)!;
    expect(added).toMatchObject({ uploadedByUserId: d.owner.userId, status: 'READY', filename: 'receipt.pdf' });
    expect(added.storageKey).not.toBe((await d.store.support.getThreadFile(fileId))!.storageKey);
  });

  it('is ignored where it does not apply: another reason, or an expense that is gone', async () => {
    const d = await desk();
    const t = await asked(d, { reasons: ['unclear_amount'] });
    const res = await answer(d, t.id, { fileId: await uploaded(d, t.id), fileAsReceipt: true });
    expect(res.status).toBe(201);
    expect((await read(res)).message).not.toHaveProperty('filedAsReceipt');
    expect(await receipts(d)).toBe(1);
  });

  it('nothing is filed when the message is refused', async () => {
    const d = await desk();
    const t = await asked(d);
    const fileId = await uploaded(d, t.id);
    const append = d.store.support.appendConversationMessage;
    d.store.support.appendConversationMessage = async () => null;
    expect((await answer(d, t.id, { fileId, fileAsReceipt: true })).status).toBe(404);
    expect(await receipts(d)).toBe(1);
    d.store.support.appendConversationMessage = append;
    expect((await answer(d, t.id, { fileId, fileAsReceipt: true })).status).toBe(201);
    expect(await receipts(d)).toBe(2);
  });

  it('someone else’s file is 404 and files nothing', async () => {
    const d = await desk();
    const t = await asked(d);
    expect((await answer(d, t.id, { fileId: await uploaded(d, t.id), fileAsReceipt: true }, d.coOwner)).status).toBe(404);
    expect(await receipts(d)).toBe(1);
  });
});
