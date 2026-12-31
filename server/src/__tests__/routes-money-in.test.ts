import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { BusinessType } from '../tax-identity/business-type.js';
import { accountantHarness, businessOf, idem, json, person, read, type Loose, type Person } from './helpers/accountants.js';

/** MUT-2622 (epic MUT-2445, ADR-796): personal money in over the routes, at 10 December 2026. */
const DECEMBER = new Date('2026-12-10T09:00:00Z');
const SALARY = { kind: 'INCOME', name: 'Lilac Clinic', currency: 'ILS', amount: '9000.00', intervalMonths: 1, startMonth: '2026-12', moneyKind: 'SALARY', payDay: 5 };

async function world(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ moneyIn: true, ...over });
  h.setNow(DECEMBER);
  const lina = await person(h, { displayName: 'Lina' });
  const as = (headers: Record<string, string>) => async (method: string, path: string, body?: unknown, version?: number): Promise<Response> => {
    const all = { ...headers, ...idem(), ...(version ? { 'if-match': String(version) } : {}) };
    return h.app.request(path, body === undefined ? { method, headers: all } : json(body, all, method));
  };
  const you = as(lina.on(lina.personalId));
  const ok = async (method: string, path: string, body?: unknown, version?: number): Promise<Loose> => {
    const res = await you(method, path, body, version);
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return read(res);
  };
  const add = async (body: Record<string, unknown> = {}) => (await ok('POST', '/v1/regular-items', { ...SALARY, ...body })).item as Loose;
  const list = () => ok('GET', '/v1/regular-items');
  const questions = async () => ((await list()).questions as Loose[]).map((q) => `${q.month} ${q.amount}`);
  const answer = (itemId: string, month: string, body: Record<string, unknown> = { answer: 'RECEIVED' }) => ok('PUT', `/v1/regular-items/${itemId}/months/${month}`, body);
  const payments = async () => (await h.store.payments.list(lina.personalId, { status: 'POSTED' }, { limit: 100, cursor: null })).items;
  const receive = (body: Record<string, unknown> = {}) => ok('POST', '/v1/income', { kind: 'received', amount: '9000.00', currency: 'ILS', occurredOn: '2026-12-05', ...body });
  return { h, lina, as, you, ok, add, list, questions, answer, payments, receive };
}
const refusal = async (res: Response) => { const { error } = await read(res); return `${res.status} ${error.details?.reason ?? error.code}`; };

describe('the switch and whose money it is', () => {
  it('off: the fields are refused, the routes are 404 and /v1/me does not name it', async () => {
    const w = await world({ moneyIn: false });
    expect((await w.ok('GET', '/v1/me')).user.features).not.toContain('money_in');
    expect(await refusal(await w.you('POST', '/v1/income', { kind: 'received', amount: '1.00', currency: 'ILS', occurredOn: '2026-12-05', moneyKind: 'GIFT' }))).toBe('422 MONEY_KIND_NOT_HERE');
    expect((await w.you('PUT', `/v1/regular-items/${randomUUID()}/months/2026-12`, { answer: 'RECEIVED' })).status).toBe(404);
    expect((await w.you('GET', '/v1/regular-items')).status).toBe(404);
  });

  it('on: /v1/me names it, a kind and a payer are saved, changed and left out, and no amount changes', async () => {
    const w = await world();
    expect((await w.ok('GET', '/v1/me')).user.features).toContain('money_in');
    const made = await w.receive({ moneyKind: 'RENT', payer: 'Flat 3' });
    expect(made).toMatchObject({ moneyKind: 'RENT', payer: 'Flat 3', amount: '9000.00', customerId: null });
    const changed = await w.ok('PATCH', `/v1/income/${made.id}`, { moneyKind: 'GIFT' }, made.version);
    expect(changed).toMatchObject({ moneyKind: 'GIFT', payer: 'Flat 3', amount: '9000.00' });
    const cleared = await w.ok('PATCH', `/v1/income/${made.id}`, { moneyKind: null }, changed.version);
    expect(cleared.moneyKind).toBeUndefined();
    expect((await w.you('PATCH', `/v1/income/${made.id}`, { moneyKind: 'RENT' }, made.version)).status).toBe(409);
    const plain = await w.receive();
    expect(plain.moneyKind).toBeUndefined();
    expect((await w.ok('GET', '/v1/entries?order=occurredOn')).items.map((e: Loose) => e.income.payer)).toContain('Flat 3');
  });

  it('a business keeps its words: a kind is refused there, and on Owed', async () => {
    const w = await world();
    const studio = await businessOf(w.h, w.lina, 'Lina Studio');
    const business = w.as(w.lina.on(studio));
    const body = { kind: 'received', amount: '10.00', currency: 'ILS', occurredOn: '2026-12-05' };
    expect(await refusal(await business('POST', '/v1/income', { ...body, moneyKind: 'SALARY' }))).toBe('422 MONEY_KIND_NOT_HERE');
    expect(await refusal(await w.you('POST', '/v1/income', { ...body, kind: 'owed', moneyKind: 'SALARY' }))).toBe('422 MONEY_KIND_NOT_HERE');
    expect((await business('POST', '/v1/income', body)).status).toBe(201);
  });

  it('someone else reaches nothing, and a member of the You reads the money without what it is', async () => {
    const w = await world();
    const item = await w.add();
    await w.answer(item.id, '2026-12');
    const omar = await person(w.h, { displayName: 'Omar' });
    expect((await read(await w.as(omar.auth)('GET', '/v1/regular-items'))).items).toEqual([]);
    expect((await w.as(omar.auth)('PUT', `/v1/regular-items/${item.id}/months/2026-12`, { answer: 'NOT_RECEIVED' })).status).toBe(404);
    expect((await w.as(omar.on(w.lina.personalId))('GET', '/v1/regular-items')).status).toBe(404);
    await w.h.store.memberships.grant(omar.userId, w.lina.personalId, w.h.now());
    const theirs = w.as(omar.on(w.lina.personalId));
    for (const path of ['/v1/entries?order=occurredOn', '/v1/payments']) {
      const body = await (await theirs('GET', path)).text();
      expect(body, path).not.toContain('Lilac Clinic');
      expect(body, path).not.toContain('SALARY');
    }
    expect((await theirs('GET', '/v1/regular-items')).status).toBe(404);
  });
});

describe('the monthly question', () => {
  it('is asked from the payday, records nothing by itself, and one answer makes one payment', async () => {
    const w = await world();
    const item = await w.add({ payDay: 12 });
    expect(await w.questions()).toEqual([]);
    expect(await refusal(await w.you('PUT', `/v1/regular-items/${item.id}/months/2026-12`, { answer: 'RECEIVED' }))).toBe('422 NOT_DUE');
    w.h.setNow(new Date('2026-12-12T09:00:00Z'));
    expect(await w.questions()).toEqual(['2026-12 9000.00']);
    expect(await w.payments()).toEqual([]);
    const [first, second] = await Promise.all([w.answer(item.id, '2026-12'), w.answer(item.id, '2026-12')]);
    await w.answer(item.id, '2026-12');
    expect((await w.payments()).map((p) => [p.amountMinor, p.receivedOn, p.moneyKind, p.payer, p.customerId])).toEqual([[900000n, '2026-12-12', 'SALARY', 'Lilac Clinic', null]]);
    expect([first, second].some((r) => r.answer?.state === 'RECEIVED')).toBe(true);
    expect((await w.answer(item.id, '2026-12', { answer: 'NOT_RECEIVED' })).answer.state).toBe('RECEIVED');
    expect(await w.questions()).toEqual([]);
    expect((await w.list()).items[0].answer).toMatchObject({ state: 'RECEIVED', amount: '9000.00' });
  });

  it('Undo takes the money back and asks again; so does undoing the entry itself', async () => {
    const w = await world();
    const item = await w.add();
    await w.answer(item.id, '2026-12');
    await w.ok('DELETE', `/v1/regular-items/${item.id}/months/2026-12`);
    expect(await w.payments()).toEqual([]);
    expect(await w.questions()).toEqual(['2026-12 9000.00']);
    const again = await w.answer(item.id, '2026-12');
    expect((await w.you('DELETE', `/v1/income/${again.answer.paymentId}`)).status).toBe(204);
    expect(await w.questions()).toEqual(['2026-12 9000.00']);
    await w.answer(item.id, '2026-12');
    expect(await w.payments()).toHaveLength(1);
  });

  it('not received records nothing and can be undone; a changed amount can stand for the coming months', async () => {
    const w = await world();
    const item = await w.add();
    expect((await w.answer(item.id, '2026-12', { answer: 'NOT_RECEIVED' })).answer).toMatchObject({ state: 'NOT_RECEIVED', amount: '0.00' });
    expect(await w.payments()).toEqual([]);
    await w.ok('DELETE', `/v1/regular-items/${item.id}/months/2026-12`);
    await w.answer(item.id, '2026-12', { answer: 'RECEIVED', amount: '9500.00', ahead: true });
    expect((await w.payments()).map((p) => p.amountMinor)).toEqual([950000n]);
    expect((await w.list()).items[0].amount).toBe('9500.00');
  });

  it.each([
    [31, '2027-02-27', '2027-01-31'],
    [31, '2027-02-28', '2027-02-28'],
    [30, '2027-02-28', '2027-02-28'],
  ])('payday %i read on %s: the latest asked is due on %s', async (payDay, today, dueOn) => {
    const w = await world();
    await w.add({ payDay });
    w.h.setNow(new Date(`${today}T09:00:00Z`));
    expect((await w.list()).questions[0].dueOn).toBe(dueOn);
  });

  it('crosses a year end, keeping a missed month beside the new one', async () => {
    const w = await world();
    await w.add();
    w.h.setNow(new Date('2027-01-06T09:00:00Z'));
    expect((await w.list()).questions.map((q: Loose) => q.dueOn)).toEqual(['2027-01-05', '2026-12-05']);
  });

  it('two regular amounts without a customer are told apart, and one typed by hand is not asked', async () => {
    const w = await world();
    const salary = await w.add();
    const rent = await w.add({ name: 'Flat 3', amount: '2000.00', moneyKind: 'RENT' });
    await w.answer(salary.id, '2026-12');
    expect((await w.list()).questions.map((q: Loose) => q.itemId)).toEqual([rent.id]);
    await w.receive({ amount: '2000.00', moneyKind: 'RENT', payer: 'flat 3' });
    expect((await w.list()).questions).toEqual([]);
    expect((await w.list()).items.map((i: Loose) => i.thisMonth.logged).sort()).toEqual(['2000.00', '9000.00']);
  });

  it('a statement already has it: Received links to it and it counts once', async () => {
    const w = await world();
    const item = await w.add();
    const { payment } = await w.h.store.payments.capture(
      { organizationId: w.lina.personalId, customerId: null, projectId: null, currency: 'ILS', amountMinor: 892000n, receivedOn: '2026-12-04', method: 'BANK', notes: null, requestId: null, createdByUserId: w.lina.userId, captureSource: 'statement', statementConfirmId: randomUUID() },
      w.h.now(),
    );
    const [question] = (await w.list()).questions;
    expect(question.statement).toEqual({ paymentId: payment.id, amount: '8920.00' });
    await w.answer(item.id, '2026-12', { answer: 'RECEIVED', paymentId: payment.id });
    expect((await w.payments()).map((p) => [p.id, p.amountMinor, p.moneyKind])).toEqual([[payment.id, 892000n, 'SALARY']]);
    await w.ok('DELETE', `/v1/regular-items/${item.id}/months/2026-12`);
    expect(await w.payments()).toHaveLength(1);
  });
});

describe('Money in’s feed (MUT-2782)', () => {
  it('pages the You’s money newest money date first, with what each one is', async () => {
    const w = await world();
    await w.receive({ occurredOn: '2026-10-01', payer: 'Oldest' });
    await w.receive({ occurredOn: '2026-12-08', moneyKind: 'GIFT', payer: 'Newest' });
    await w.receive({ occurredOn: '2026-11-03', payer: 'Middle' });
    const first = await w.ok('GET', '/v1/profile-entries?kinds=received&limit=2');
    expect(first.items.map((e: Loose) => e.income.payer)).toEqual(['Newest', 'Middle']);
    const second = await w.ok('GET', `/v1/profile-entries?kinds=received&limit=2&cursor=${first.nextCursor}`);
    expect(second.items.map((e: Loose) => e.income.payer)).toEqual(['Oldest']);
    expect(second.nextCursor).toBeNull();
  });

  it('says a statement brought the money, with or without a kind, to the You’s owner only', async () => {
    const w = await world();
    await w.h.store.payments.capture(
      { organizationId: w.lina.personalId, customerId: null, projectId: null, currency: 'ILS', amountMinor: 892000n, receivedOn: '2026-12-04', method: 'BANK', notes: null, requestId: null, createdByUserId: w.lina.userId, captureSource: 'statement', statementConfirmId: randomUUID() },
      w.h.now(),
    );
    expect((await w.ok('GET', '/v1/profile-entries?kinds=received')).items[0].income.onStatement).toBe(true);
    const omar = await person(w.h, { displayName: 'Omar' });
    await w.h.store.memberships.grant(omar.userId, w.lina.personalId, w.h.now());
    const theirs = await read(await w.as(omar.on(w.lina.personalId))('GET', '/v1/profile-entries?kinds=received'));
    expect(theirs.items[0].income.onStatement).toBeUndefined();
  });
});

describe('from my business', () => {
  async function owner(type: BusinessType) {
    const w = await world({ ownWithdrawals: true });
    const studio = await businessOf(w.h, w.lina, 'Lina Studio');
    await w.h.store.taxIdentities.put(studio, { legalName: null, tradeName: null, businessType: type, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, null, w.h.now());
    const item = await w.add({ kind: 'PAY_YOURSELF', name: null, moneyKind: 'FROM_BUSINESS', businessId: studio });
    const taken = () => w.h.store.ownWithdrawals.listByPerson(w.lina.userId, {});
    return { ...w, studio, item, taken };
  }

  it('a sole trader: Received is one Pay yourself record, and no payment', async () => {
    const w = await owner('EXEMPT');
    await w.answer(w.item.id, '2026-12');
    await w.answer(w.item.id, '2026-12');
    expect((await w.taken()).map((t) => [t.organizationId, t.amountMinor, t.occurredOn])).toEqual([[w.studio, 900000n, '2026-12-05']]);
    expect(await w.payments()).toEqual([]);
    await w.ok('DELETE', `/v1/regular-items/${w.item.id}/months/2026-12`);
    expect(await w.taken()).toEqual([]);
  });

  it('a company: plain money in with that kind', async () => {
    const w = await owner('COMPANY');
    await w.answer(w.item.id, '2026-12');
    expect(await w.taken()).toEqual([]);
    expect((await w.payments()).map((p) => p.moneyKind)).toEqual(['FROM_BUSINESS']);
  });

  it('someone else’s business cannot be named', async () => {
    const w = await world({ ownWithdrawals: true });
    const omar = await person(w.h, { displayName: 'Omar' });
    const theirs = await businessOf(w.h, omar, 'Omar Studio');
    expect((await w.you('POST', '/v1/regular-items', { ...SALARY, moneyKind: 'FROM_BUSINESS', businessId: theirs })).status).toBe(404);
  });
});

describe('a payslip', () => {
  it('is attached by the person, on their own entry only, and hidden from another reader of the You', async () => {
    const storage = new MemoryAttachmentStorage();
    const w = await world({ attachments: storage, attachmentScan: true });
    // No kind on the entry: a payslip is the person's alone either way.
    const made = await w.receive();
    const body = { filename: 'payslip-12.pdf', mimeType: 'application/pdf', sizeBytes: 4 };
    const started = await w.ok('POST', `/v1/income/${made.id}/payslip`, body);
    expect(started.attachment).toMatchObject({ paymentId: made.id, status: 'PENDING_UPLOAD' });
    storage.put(`org/${w.lina.personalId}/${started.attachment.id}`, { sizeBytes: 4, contentType: 'application/pdf' }, new TextEncoder().encode('%PDF'));
    expect(await w.ok('POST', `/v1/income/${made.id}/payslip/${started.attachment.id}/complete`)).toMatchObject({ status: 'READY' });
    const list = async (send: (m: string, p: string) => Promise<Response>) => (await read(await send('GET', `/v1/attachments?paymentId=${made.id}`))).items;
    const omar: Person = await person(w.h, { displayName: 'Omar' });
    expect((await w.as(omar.on(omar.personalId))('POST', `/v1/income/${made.id}/payslip`, body)).status).toBe(404);
    await w.h.store.memberships.grant(omar.userId, w.lina.personalId, w.h.now());
    const theirs = w.as(omar.on(w.lina.personalId));
    expect(await list(theirs)).toEqual([]);
    expect((await read(await theirs('GET', '/v1/attachments'))).items).toEqual([]);
    expect((await list(w.you)).map((f: Loose) => f.id)).toEqual([started.attachment.id]);
    expect((await theirs('GET', `/v1/attachments/${started.attachment.id}/download`)).status).toBe(404);
  });
});

describe('nothing about personal money leaves as a notification', () => {
  it('no push, notification, moment or reminder code reads what is regular or what money in is', () => {
    const src = join(__dirname, '..');
    const files = ['push', 'notifications', 'moments', 'reminders'].flatMap((dir) => {
      try {
        return (readdirSync(join(src, dir), { recursive: true }) as string[]).filter((f) => f.endsWith('.ts')).map((f) => join(src, dir, f));
      } catch {
        return [];
      }
    });
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => /regularItems|regularMonths|moneyKind|\.payer\b|ownWithdrawals/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
