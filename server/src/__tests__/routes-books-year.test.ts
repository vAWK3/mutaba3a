import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { FakePushSender } from '../push/fake-sender.js';
import { renderPush } from '../push/messages.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { VatPeriodKind } from '../vat-periods/types.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-2519 (ADR-773): Books by month. The financial year's periods with what is left in each; handing over any ended one,
 * announced or not, without moving the current period; and the owners told once when the accountant takes it.
 * The harness's day is 2026-11-06.
 */
const PHONE = { 'x-app-platform': 'ios' };

async function setup(over: { kind?: VatPeriodKind; accountant?: boolean; startMonth?: number; flag?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const sender = new FakePushSender();
  const h = accountantHarness({ store, push: createPushService({ store, sender, logger: pino({ level: 'silent' }) }), vatPeriodReminders: over.flag ?? true, businessHome: true });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  const accountant = over.accountant === false ? null : await shared(h, owner, profileId);
  if (over.kind) await store.vatPeriods.setKind({ organizationId: profileId, kind: over.kind, userId: owner.userId, at: h.now() });
  if (over.startMonth) await store.budgets.setFiscalStart(profileId, over.startMonth, h.now());
  const year = async (query = '', who: Person = owner) => h.app.request(`/v1/profiles/${profileId}/books-year${query}`, { headers: who.auth });
  const done = (key: string, who: Person = owner) => h.app.request(`/v1/profiles/${profileId}/vat-periods/${key}/done`, json({}, who.auth));
  const review = (key: string, body: Loose) => h.app.request(`/v1/clients/${profileId}/vat-periods/${key}/review`, json(body, accountant!.auth));
  const current = async () => (await read(await h.app.request(`/v1/profiles/${profileId}/vat-periods/current`, { headers: owner.auth }))).period;
  return { h, store, sender, owner, profileId, accountant: accountant!, year, done, review, current };
}
const periodIn = (body: Loose, key: string): Loose => body.periods.find((p: Loose) => p.periodKey === key);
const announce = (h: AccountantHarness, profileId: string, periodKey: string) => h.store.vatPeriods.announce({ organizationId: profileId, periodKey, at: h.now(), followUpDueAt: null });
const readyMails = (h: AccountantHarness, who: Person) => h.transport.list({ to: who.email }).filter((m) => m.template === 'period-ready');

describe('GET /v1/profiles/{profileId}/books-year', () => {
  it('lists the year’s months; only ended ones can be handed over', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    const res = await t.year();
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ year: 2026, startMonth: 1, currentYear: 2026, hasAccountant: true, undatedToCheck: 0 });
    expect(body.periods).toHaveLength(12);
    expect(periodIn(body, '2026-M10')).toEqual({
      periodKey: '2026-M10', kind: 'MONTHLY', year: 2026, firstMonth: 10, lastMonth: 10, startDate: '2026-10-01', endDate: '2026-10-31', ended: true, due: '2026-11-15',
      state: null, note: null, doneAt: null, reviewedAt: null, closed: false, open: { toCheck: 0, needsReceipt: 0, booksCheck: 0, total: 0 },
    });
    expect(periodIn(body, '2026-M11').ended).toBe(false);
  });

  it('follows the start month, and takes another year', async () => {
    const t = await setup({ kind: 'BIMONTHLY', startMonth: 4 });
    const now = await read(await t.year());
    expect(now.year).toBe(2026);
    expect(now.periods.map((p: Loose) => p.periodKey)).toEqual(['2026-B2', '2026-B3', '2026-B4', '2026-B5', '2026-B6', '2027-B1']);
    expect((await read(await t.year('?year=2025'))).periods.at(-1).periodKey).toBe('2026-B1');
    expect((await t.year('?year=12')).status).toBe(422);
  });

  it('gives no VAT day to a business that files by year or not at all', async () => {
    for (const kind of ['YEARLY', 'NONE'] as const) {
      const body = await read(await (await setup({ kind })).year());
      expect(body.periods).toHaveLength(12);
      expect(body.periods.every((p: Loose) => p.due === null)).toBe(true);
    }
  });

  it('counts what is left by its own date, per month and per pair', async () => {
    for (const [kind, key] of [['MONTHLY', '2026-M10'], ['BIMONTHLY', '2026-B5']] as const) {
      const t = await setup({ kind });
      const expense = (occurredOn: string) => t.h.app.request('/v1/expenses', json({ amount: '12.00', currency: 'ILS', occurredOn, title: 'Fuel' }, { ...t.owner.on(t.profileId), ...idem() }));
      for (const day of ['2026-10-01', '2026-10-31', '2026-08-31']) expect((await expense(day)).status).toBe(201);
      const receipt = async (date: string | null) => {
        const r = await t.store.expenseReceipts.create({ organizationId: t.profileId, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-05', uploadedByUserId: t.owner.userId, requestId: null, ...(date ? { suggested: { readerVersion: 't', date: { value: date, confidence: 'high' } } } : {}) } as never, t.h.now());
        await t.store.expenseReceipts.complete(t.profileId, r.id, t.h.now());
      };
      for (const date of ['2026-10-12', null]) await receipt(date);
      const body = await read(await t.year());
      expect(periodIn(body, key).open).toEqual({ toCheck: 1, needsReceipt: 2, booksCheck: 0, total: 3 });
      expect(body.undatedToCheck).toBe(1);
    }
  });

  it('counts the books check’s findings by their day, without what Needs receipt or To review counts, and without the undated ones', async () => {
    const store = new MemoryLedgerStore();
    const finding = (rule: string, subjectOn: string | null) => ({ rule, subjectOn });
    store.booksCheck.latest = async () => ({ run: {}, findings: [finding('R1', '2026-09-30'), finding('R5', '2026-10-02'), finding('R4', '2026-10-02'), finding('R2', null)] }) as never;
    for (const [booksCheck, september, october] of [[true, 1, 0], [false, 0, 0]] as const) {
      const h = accountantHarness({ store, vatPeriodReminders: true, ...(booksCheck ? { booksCheck: { fx: null } } : {}) });
      const owner = await person(h);
      const profileId = await businessOf(h, owner);
      const body = await read(await h.app.request(`/v1/profiles/${profileId}/books-year`, { headers: owner.auth }));
      expect(periodIn(body, '2026-M9').open).toMatchObject({ booksCheck: september, total: september });
      expect(periodIn(body, '2026-M10').open).toMatchObject({ booksCheck: october, total: october });
    }
  });

  it('marks a closed month beside its state', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    const org = (await t.store.organizations.getById(t.profileId))!;
    t.store.organizations.getById = async () => ({ ...org, closedThroughMonth: '2026-09' });
    const body = await read(await t.year());
    expect(periodIn(body, '2026-M9')).toMatchObject({ closed: true, state: null });
    expect(periodIn(body, '2026-M10').closed).toBe(false);
  });

  it('is the owners’: not the accountant’s, a stranger’s or a personal profile’s, and dark with the flag', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    expect((await t.year('', t.accountant)).status).toBe(404);
    expect((await t.year('', await person(t.h))).status).toBe(404);
    expect((await t.h.app.request(`/v1/profiles/${t.owner.personalId}/books-year`, { headers: t.owner.auth })).status).toBe(404);
    expect((await (await setup({ flag: false })).year()).status).toBe(404);
  });
});

describe('handing over a month nobody announced', () => {
  it('hands it over, mails the accountant once, and leaves the current period alone', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    await announce(t.h, t.profileId, '2026-M10');
    const res = await t.done('2026-M3');
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ periodKey: '2026-M3', state: 'CLIENT_DONE', announcedAt: '2026-04-01T00:00:00.000Z' });
    expect((await t.done('2026-M3')).status).toBe(200);
    expect(readyMails(t.h, t.accountant)).toHaveLength(1);
    expect((await t.current()).periodKey).toBe('2026-M10');
    expect(await t.store.vatPeriods.recordOf(t.profileId, '2026-M3')).toMatchObject({ followUpDueAt: null });
    expect(periodIn(await read(await t.year()), '2026-M3')).toMatchObject({ state: 'CLIENT_DONE', closed: false });
  });

  it('a yearly filer hands over months, and its year stays the current period', async () => {
    const t = await setup({ kind: 'YEARLY' });
    await t.store.vatPeriods.announce({ organizationId: t.profileId, periodKey: '2025-Y', at: new Date('2026-01-01T06:00:00Z'), followUpDueAt: null });
    expect((await t.done('2026-M10')).status).toBe(200);
    expect((await t.current()).periodKey).toBe('2025-Y');
  });

  it('refuses a period that has not ended, another rhythm’s, a year, and a malformed key: 404, nothing stored', async () => {
    const t = await setup({ kind: 'BIMONTHLY' });
    for (const key of ['2026-B6', '2026-M3', '2025-Y', '1999-B1', '2026-X1']) expect((await t.done(key)).status, key).toBe(404);
    expect(await t.store.vatPeriods.recordsOf(t.profileId)).toEqual([]);
    expect((await t.done('2026-B2')).status).toBe(200);
  });

  it('with no accountant: 409 NO_ACCOUNTANT and nothing stored', async () => {
    const t = await setup({ kind: 'MONTHLY', accountant: false });
    const res = await t.done('2026-M3');
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'NO_ACCOUNTANT' });
    expect(await t.store.vatPeriods.recordsOf(t.profileId)).toEqual([]);
    expect(await read(await t.year())).toMatchObject({ hasAccountant: false });
  });

  it('a period the accountant took is 409 VAT_PERIOD_STATE', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    await t.done('2026-M3');
    expect((await t.review('2026-M3', { decision: 'CONFIRMED' })).status).toBe(200);
    const again = await t.done('2026-M3');
    expect(again.status).toBe(409);
    expect((await read(again)).error.code).toBe('VAT_PERIOD_STATE');
  });

  it('only an owner: the accountant and a stranger get 404 and store nothing', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    for (const who of [t.accountant, await person(t.h)]) expect((await t.done('2026-M3', who)).status).toBe(404);
    expect(await t.store.vatPeriods.recordsOf(t.profileId)).toEqual([]);
  });
});

describe('the accountant took it (period_taken)', () => {
  const bell = async (t: Awaited<ReturnType<typeof setup>>, headers: Record<string, string> = {}): Promise<Loose[]> =>
    ((await read(await t.h.app.request('/v1/me/notifications', { headers: { ...t.owner.auth, ...headers } }))).items as Loose[]).filter((i) => i.reminderKind === 'period_taken');

  it('tells the owner once, by push and bell, with no mail and no name', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    await t.h.app.request('/v1/push-devices', json({ platform: 'ios', token: 'owner-phone' }, t.owner.auth));
    await t.done('2026-M3');
    const mails = t.h.transport.list({ to: t.owner.email }).length;
    expect((await t.review('2026-M3', { decision: 'CONFIRMED' })).status).toBe(200);
    expect((await t.review('2026-M3', { decision: 'CONFIRMED' })).status).toBe(409);
    expect(t.sender.deliveries).toHaveLength(1);
    expect(t.sender.deliveries[0]).toMatchObject({ token: 'owner-phone', body: 'Your accountant took the period’s records', data: { kind: 'period_taken', profileId: t.profileId, periodKey: '2026-M3' } });
    expect(await bell(t)).toEqual([expect.objectContaining({ subject: '2026-M3', read: false, target: { type: 'period', profileId: t.profileId, periodKey: '2026-M3' } })]);
    expect(t.h.transport.list({ to: t.owner.email })).toHaveLength(mails);
  });

  it('asking for more is not taking it', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    await t.done('2026-M3');
    expect((await t.review('2026-M3', { decision: 'MORE_NEEDED' })).status).toBe(200);
    expect(await bell(t)).toEqual([]);
  });

  it('keeps the row from a phone that cannot word it until it says `taken`', async () => {
    const t = await setup({ kind: 'MONTHLY' });
    await t.done('2026-M3');
    await t.review('2026-M3', { decision: 'CONFIRMED' });
    expect(await bell(t, { ...PHONE, 'x-mutaba3a-notices': 'approvals, joined' })).toEqual([]);
    expect(await bell(t, { ...PHONE, 'x-mutaba3a-notices': 'taken' })).toHaveLength(1);
  });

  it('has words in the three languages', () => {
    expect(renderPush('period_taken', {}, 'ar').body).toBe('استلم محاسبك سجلات الفترة');
    expect(renderPush('period_taken', {}, 'he').body).toBe('רואה החשבון שלך קיבל את מסמכי התקופה');
  });
});
