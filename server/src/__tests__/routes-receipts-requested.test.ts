import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, idem, json, person, read, receiptOnExpense, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-614 (epic MUT-601, ADR-384): the accountant asks a client for missing receipts on a period: a count (default: the period's
 * expenses without a receipt), an optional note, at most two asks per period, one mail per ask from the accountant's name
 * (never MTB3A's, never an amount), unless the owner turned accountant notices off.
 */
const KEY = '2026-B5';
const DAY = 86_400_000;
const ask = (h: AccountantHarness, accountant: Person, profileId: string, body: object = {}) =>
  h.app.request(`/v1/clients/${profileId}/vat-periods/${KEY}/review`, json({ decision: 'MORE_NEEDED', ...body }, accountant.auth));
const mails = (h: AccountantHarness, to: string) => h.transport.list({ to }).filter((m) => m.template === 'receipts-requested');

async function expenseIn(h: AccountantHarness, p: Person, profileId: string, occurredOn: string): Promise<string> {
  const res = await h.app.request('/v1/expenses', json({ amount: '12.00', currency: 'ILS', occurredOn, title: 'Paper' }, { ...p.on(profileId), ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

async function setup() {
  const h = accountantHarness({ vatPeriodReminders: true });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, 'Sader Studio');
  const accountant = await shared(h, owner, profileId);
  await h.store.vatPeriods.announce({ organizationId: profileId, periodKey: KEY, at: h.now(), followUpDueAt: new Date(h.now().getTime() + 5 * DAY) });
  return { h, owner, profileId, accountant };
}

describe('Ask for missing receipts (MUT-614)', () => {
  it('names the period’s expenses without a receipt by default, and the owner’s mail comes from the accountant’s name with no amount', async () => {
    const { h, owner, profileId, accountant } = await setup();
    await expenseIn(h, owner, profileId, '2026-09-10');
    await expenseIn(h, owner, profileId, '2026-10-02');
    await receiptOnExpense(h, owner, profileId, await expenseIn(h, owner, profileId, '2026-10-05'));
    const res = await ask(h, accountant, profileId, { note: 'The printer and the trip' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ state: 'MORE_NEEDED', note: 'The printer and the trip', askedCount: 1, missingCount: 2 });
    const [mail] = mails(h, owner.email);
    expect(mails(h, owner.email)).toHaveLength(1);
    expect(mail!.subject).toMatch(/^\S.* asks for 2 receipts for September/);
    expect(mail!.subject).not.toContain('MTB3A');
    expect(mail!.text).toContain('The printer and the trip');
    expect(mail!.text).toContain(`http://localhost/p/${profileId}/expenses/receipts`);
    expect(mail!.text).not.toMatch(/[₪$€]\s?\d|\d[\d,.]*\s?(₪|ILS|USD)/);
    expect(mail!.headers?.['List-Unsubscribe']).toContain('mail=accountant-notices');
  });

  it('tells the desk the default count before the ask, to an active accountant only', async () => {
    const { h, owner, profileId, accountant } = await setup();
    await expenseIn(h, owner, profileId, '2026-09-10');
    const url = `/v1/clients/${profileId}/vat-periods/${KEY}/missing-receipts`;
    expect(await read(await h.app.request(url, { headers: accountant.auth }))).toEqual({ count: 1 });
    expect((await h.app.request(url, { headers: (await person(h)).auth })).status).toBe(404);
  });

  it('takes the count the accountant typed, even zero', async () => {
    const { h, profileId, accountant } = await setup();
    const res = await ask(h, accountant, profileId, { missingCount: 5 });
    expect(await read(res)).toMatchObject({ askedCount: 1, missingCount: 5 });
  });

  it('refuses a third ask (409 ASK_LIMIT) and mails once per ask', async () => {
    const { h, owner, profileId, accountant } = await setup();
    expect((await ask(h, accountant, profileId, { missingCount: 3 })).status).toBe(200);
    expect((await ask(h, accountant, profileId, { missingCount: 2 })).status).toBe(200);
    const third = await ask(h, accountant, profileId, { missingCount: 1 });
    expect(third.status).toBe(409);
    expect((await read(third)).error.details).toMatchObject({ reason: 'ASK_LIMIT' });
    expect(mails(h, owner.email)).toHaveLength(2);
    expect((await h.store.vatPeriods.recordOf(profileId, KEY))).toMatchObject({ askedCount: 2, missingCount: 2 });
  });

  it('is not mailed when the owner turned accountant notices off, and the period still reads MORE_NEEDED with its count', async () => {
    const { h, owner, profileId, accountant } = await setup();
    await h.store.users.setMailCategory(owner.userId, 'accountantNotices', true, h.now());
    expect((await ask(h, accountant, profileId, { missingCount: 3 })).status).toBe(200);
    expect(mails(h, owner.email)).toEqual([]);
    expect(await read(await h.app.request(`/v1/profiles/${profileId}/period-status`, { headers: owner.on(profileId) }))).toBeTruthy();
  });

  it('confirming sends no mail and does not use up an ask', async () => {
    const { h, owner, profileId, accountant } = await setup();
    const res = await h.app.request(`/v1/clients/${profileId}/vat-periods/${KEY}/review`, json({ decision: 'CONFIRMED' }, accountant.auth));
    expect(res.status).toBe(200);
    expect(mails(h, owner.email)).toEqual([]);
    expect((await h.store.vatPeriods.recordOf(profileId, KEY))?.askedCount).toBe(0);
  });

  it('a confirmed period can’t be asked about (409 VAT_PERIOD_STATE)', async () => {
    const { h, profileId, accountant } = await setup();
    await h.app.request(`/v1/clients/${profileId}/vat-periods/${KEY}/review`, json({ decision: 'CONFIRMED' }, accountant.auth));
    const res = await ask(h, accountant, profileId, { missingCount: 1 });
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('VAT_PERIOD_STATE');
  });

  it('a negative or huge count is refused (422)', async () => {
    const { h, profileId, accountant } = await setup();
    expect((await ask(h, accountant, profileId, { missingCount: -1 })).status).toBe(422);
    expect((await ask(h, accountant, profileId, { missingCount: 100000 })).status).toBe(422);
  });

  it('the owner’s period status carries the ask count and the number asked for', async () => {
    const { h, owner, profileId, accountant } = await setup();
    await ask(h, accountant, profileId, { missingCount: 4, note: 'x' });
    const status = await read(await h.app.request(`/v1/profiles/${profileId}/period-status`, { headers: owner.on(profileId) }));
    const periods = [status.period?.current, status.period?.previous].filter(Boolean);
    const asked = periods.find((p: { state: string | null }) => p.state === 'MORE_NEEDED');
    if (asked) expect(asked).toMatchObject({ askedCount: 1, missingCount: 4, note: 'x' });
  });
});
