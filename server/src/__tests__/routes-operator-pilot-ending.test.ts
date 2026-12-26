import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { pilotEndingMessage, whatsappDigits } from '../billing/pilot-ending.js';
import { get, harness, operator, passwordSignIn, person, read, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-1108 (epic MUT-1101, ADR-388): Operator › Pilot ending. 404 for a non-operator; the list sorts by the end date with
 * paid testers last; the recap numbers are the API's; the message is in the tester's language; wa.me only for an
 * international phone. The harness clock starts 27 Oct 2026 09:00Z.
 */
const GRANT = { organizationId: null, tier: 'BUSINESS' as const, reason: 'pilot', grantedBy: 'admin', audit: [] };
const at = (iso: string) => new Date(iso);

async function tester(h: Harness, endsAt: string, over: { locale?: 'en' | 'ar' | 'he'; phone?: string | null; name?: string } = {}) {
  const p = await person(h);
  await h.store.users.setLocale(p.id, over.locale ?? 'en', h.clock.now);
  if (over.phone !== undefined) await h.store.users.setPhone(p.id, over.phone, h.clock.now);
  const grant = await h.store.billing.createGrant({ id: randomUUID(), userId: p.id, ...GRANT, expiresAt: at(endsAt), cohort: 'dec-2026', at: at('2026-09-27T09:00:00Z') });
  return { ...p, grant };
}

describe('Operator › Pilot ending (MUT-1108)', () => {
  it('is 404 for a person who is not an operator', async () => {
    const h = harness();
    const p = await person(h);
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await get(h, '/v1/operator/pilot-ending', token)).status).toBe(404);
  });

  it('is empty while PILOT_END is off', async () => {
    const h = harness();
    const op = await operator(h);
    await tester(h, '2026-11-10T21:59:59Z');
    expect(await read(await get(h, '/v1/operator/pilot-ending', op.token))).toEqual({ items: [] });
  });

  it('lists pilots ending within 30 days or in grace, soonest end first, paid last', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    h.clock.now = at('2026-12-01T09:00:00Z');
    const op = await operator(h);
    const grace = await tester(h, '2026-11-30T21:59:59Z'); // ended 30 Nov: day 2 of the grace
    const soon = await tester(h, '2026-12-10T21:59:59Z');
    const later = await tester(h, '2026-12-28T21:59:59Z');
    const far = await tester(h, '2027-03-01T21:59:59Z'); // 90 days: not listed
    const done = await tester(h, '2026-11-01T21:59:59Z'); // the grace is over: not listed
    const paid = await tester(h, '2026-12-05T21:59:59Z');
    const customer = `cus_${randomUUID()}`;
    await h.store.billing.saveAccount({ stripeCustomerId: customer, userId: paid.id, country: null, currency: 'ILS', at: h.clock.now, linkAudit: [] });
    await h.store.billing.saveSubscription({ stripeCustomerId: customer, stripeSubscriptionId: `sub_${randomUUID()}`, tier: 'BUSINESS', organizationId: null, status: 'active', currentPeriodEnd: at('2027-12-01T00:00:00Z'), cancelAtPeriodEnd: false, priceLookupKey: 'x', founderUntil: null, stripeUpdatedAt: h.clock.now, at: h.clock.now, audit: { profileIds: [], source: 'webhook', eventId: 'e', requestId: 'r' } });
    const body = await read(await get(h, '/v1/operator/pilot-ending', op.token));
    expect(body.items.map((r: { userId: string }) => r.userId)).toEqual([grace.id, soon.id, later.id, paid.id]);
    const [g, s, l, p] = body.items;
    expect(g).toMatchObject({ state: 'grace', daysLeft: 7, stage: 'grace', paid: false });
    expect(s).toMatchObject({ state: 'running', daysLeft: 9, stage: 'd14', paid: false });
    expect(l).toMatchObject({ state: 'running', daysLeft: 27, stage: 'd30' });
    expect(p.paid).toBe(true);
    expect([far.id, done.id].some((id) => body.items.some((r: { userId: string }) => r.userId === id))).toBe(false);
  });

  it('shows the stage the mail reached, a mail that waits, co-owners, last sign-in and the recap headline', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const t = await tester(h, '2026-11-10T21:59:59Z');
    await h.store.billing.recordPilotEndNotice({ id: randomUUID(), userId: t.id, grantId: t.grant.id, stage: 'd14', channel: 'MAIL', outcome: 'sent', reason: null, at: h.clock.now });
    await h.store.billing.recordPilotEndNotice({ id: randomUUID(), userId: t.id, grantId: t.grant.id, stage: 'd14', channel: 'MAIL', outcome: 'sent', reason: null, at: h.clock.now });
    await h.store.billing.recordPilotEndNotice({ id: randomUUID(), userId: t.id, grantId: t.grant.id, stage: 'd7', channel: 'MAIL', outcome: 'capped', reason: 'budget', at: h.clock.now });
    h.clock.now = at('2026-11-03T09:00:00Z'); // 7 days to the last day: stage d7
    const op = await operator(h);
    const [row] = (await read(await get(h, '/v1/operator/pilot-ending', op.token))).items;
    expect(row).toMatchObject({ stage: 'd7', mailReached: 'd14', mailPending: 'capped', coOwners: [], lastSignInAt: null, recap: null, email: t.email });
  });

  it('writes the message in the tester’s language and gives wa.me only for an international phone', () => {
    expect(whatsappDigits('+972 52-123-4567')).toBe('972521234567');
    expect(whatsappDigits('00972521234567')).toBe('972521234567');
    expect(whatsappDigits('052-1234567')).toBeNull();
    expect(whatsappDigits(null)).toBeNull();
    const base = { displayName: 'Sima Khoury', state: 'running' as const, endsOn: { year: 2027, month: 2, day: 28 }, starterOn: { year: 2027, month: 3, day: 8 }, recap: { transactions: 137, allocationNumbers: 41, minutesSaved: 600 }, link: 'https://app.example.test/?billing=true' };
    expect(pilotEndingMessage({ ...base, locale: 'en' })).toBe('Hi Sima, your MTB3A pilot ends Sunday, February 28, 2027. You recorded 137 transactions and 41 allocation numbers. https://app.example.test/?billing=true');
    expect(pilotEndingMessage({ ...base, locale: 'ar' })).toContain('سجّلت الحركات: 137 وأرقام التخصيص: 41');
    expect(pilotEndingMessage({ ...base, locale: 'ar' })).toContain('شباط');
    expect(pilotEndingMessage({ ...base, locale: 'he' })).toContain('רשמת 137 תנועות ו-41 מספרי הקצאה');
    expect(pilotEndingMessage({ ...base, locale: 'en', state: 'grace' })).toContain('Starter from Monday, March 8, 2027.');
    expect(pilotEndingMessage({ ...base, locale: 'en', recap: null })).not.toContain('You recorded');
  });
});
