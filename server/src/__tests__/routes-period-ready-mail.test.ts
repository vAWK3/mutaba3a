import { describe, expect, it } from 'vitest';
import { accountantHarness, acceptInvite, businessOf, idem, inviteAccountant, inviteTokenFor, json, person, read, receiptOnExpense, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { readable } from '../test/mail-text.js';

/**
 * MUT-613 (epic MUT-601, ADR-384): the owner's "Send to my accountant" is the existing Done. Every accountant with an ACTIVE grant
 * hears once (counts only), at most one mail per period per accountant per day, unless they turned accountant notices off.
 * Without an ACTIVE accountant the Done answers 409 NO_ACCOUNTANT and changes nothing.
 */
const KEY = '2026-B5';
const DAY = 86_400_000;
const done = (h: AccountantHarness, owner: Person, profileId: string) => h.app.request(`/v1/profiles/${profileId}/vat-periods/${KEY}/done`, json({}, owner.auth));
const readyMails = (h: AccountantHarness, to: string) => h.transport.list({ to }).filter((m) => m.template === 'period-ready');

async function expenseIn(h: AccountantHarness, p: Person, profileId: string, occurredOn: string): Promise<string> {
  const res = await h.app.request('/v1/expenses', json({ amount: '12.00', currency: 'ILS', occurredOn, title: 'Paper' }, { ...p.on(profileId), ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

async function setup() {
  const h = accountantHarness({ vatPeriodReminders: true });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, 'Sader Studio');
  await h.store.vatPeriods.announce({ organizationId: profileId, periodKey: KEY, at: h.now(), followUpDueAt: new Date(h.now().getTime() + 5 * DAY) });
  return { h, owner, profileId };
}

describe('the period-ready mail (MUT-613)', () => {
  it('mails each ACTIVE accountant once: profile, period, counts, a link to the client’s books, the category’s unsubscribe; no amounts', async () => {
    const { h, owner, profileId } = await setup();
    const a1 = await shared(h, owner, profileId);
    const a2 = await shared(h, owner, profileId);
    await expenseIn(h, owner, profileId, '2026-09-10');
    await receiptOnExpense(h, owner, profileId, await expenseIn(h, owner, profileId, '2026-10-02'));
    expect((await done(h, owner, profileId)).status).toBe(200);
    const [mail] = readyMails(h, a1.email);
    expect(readyMails(h, a1.email)).toHaveLength(1);
    expect(readyMails(h, a2.email)).toHaveLength(1);
    expect(mail!.subject).toContain('Sader Studio sent');
    expect(mail!.subject).toContain('September');
    expect(mail!.text).toContain(`http://localhost/client-books/${profileId}?from=2026-09&to=2026-10`);
    expect(readable(mail!.text)).toMatch(/Expenses: 2/);
    expect(readable(mail!.text)).toMatch(/With receipt: 1/);
    expect(readable(mail!.text)).not.toMatch(/[₪$€]\s?\d|\d[\d,.]*\s?(₪|ILS|USD)/);
    expect(mail!.headers?.['List-Unsubscribe']).toContain('mail=accountant-notices');
    expect(h.transport.list({ to: owner.email }).filter((m) => m.template === 'period-ready')).toEqual([]);
  });

  it('a second Done the same day mails no one again; the next day (after edits) tells them again', async () => {
    const { h, owner, profileId } = await setup();
    const acc = await shared(h, owner, profileId);
    await done(h, owner, profileId);
    await done(h, owner, profileId);
    expect(readyMails(h, acc.email)).toHaveLength(1);
    h.setNow(new Date(h.now().getTime() + DAY));
    await done(h, owner, profileId);
    expect(readyMails(h, acc.email)).toHaveLength(2);
  });

  it('skips an accountant who turned accountant notices off, and mails the others', async () => {
    const { h, owner, profileId } = await setup();
    const quiet = await shared(h, owner, profileId);
    const other = await shared(h, owner, profileId);
    await h.store.users.setMailCategory(quiet.userId, 'accountantNotices', true, h.now());
    await done(h, owner, profileId);
    expect(readyMails(h, quiet.email)).toEqual([]);
    expect(readyMails(h, other.email)).toHaveLength(1);
  });

  it('turning off period notices does not stop it (accountant notices have their own switch)', async () => {
    const { h, owner, profileId } = await setup();
    const acc = await shared(h, owner, profileId);
    await h.store.users.setMailCategory(acc.userId, 'periodNotices', true, h.now());
    await done(h, owner, profileId);
    expect(readyMails(h, acc.email)).toHaveLength(1);
  });

  it('a pending invite gets nothing: with no ACTIVE accountant the Done is 409 NO_ACCOUNTANT and the period stays OPEN', async () => {
    const { h, owner, profileId } = await setup();
    await inviteAccountant(h, owner, profileId, 'later@books.ps');
    const res = await done(h, owner, profileId);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'NO_ACCOUNTANT' });
    expect((await h.store.vatPeriods.recordOf(profileId, KEY))?.state).toBe('OPEN');
    expect(readyMails(h, 'later@books.ps')).toEqual([]);
    // once the invite is accepted the same call works
    const acc = await person(h, { email: 'later@books.ps' });
    await acceptInvite(h, acc, inviteTokenFor(h, 'later@books.ps'));
    expect((await done(h, owner, profileId)).status).toBe(200);
    expect(readyMails(h, 'later@books.ps')).toHaveLength(1);
  });

  it('an accountant who left is not mailed', async () => {
    const { h, owner, profileId } = await setup();
    const gone = await shared(h, owner, profileId);
    const stays = await shared(h, owner, profileId);
    await h.app.request(`/v1/clients/${profileId}`, { method: 'DELETE', headers: gone.auth });
    await done(h, owner, profileId);
    expect(readyMails(h, gone.email)).toEqual([]);
    expect(readyMails(h, stays.email)).toHaveLength(1);
  });
});
