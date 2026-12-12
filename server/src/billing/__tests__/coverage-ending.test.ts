import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../../email/mailer.js';
import { MemoryMailTransport } from '../../email/transports/memory.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { coverageEndingForProfile, coverageEndingOf, creatorCoverageEnding, warnCoOwners } from '../coverage-ending.js';

/**
 * MUT-846: co-owners are told whenever the creator's coverage of a shared profile is ending: the creator closes their
 * account, cancels, or their plan lapses. No mail while the creator's plan continues.
 */
const logger = pino({ level: 'silent' });
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2027-03-10T09:07:00Z');
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
const plan = (over: Partial<{ tier: string; status: string; currentPeriodEnd: Date; cancelAtPeriodEnd: boolean }> = {}) => ({ tier: 'FREELANCER', status: 'active', currentPeriodEnd: at(20), cancelAtPeriodEnd: false, ...over }) as never;

describe('creatorCoverageEnding', () => {
  it('null while the plan continues, or when nothing paid covers', () => {
    expect(creatorCoverageEnding({ subscriptions: [plan()], closure: null, now: NOW })).toBeNull();
    expect(creatorCoverageEnding({ subscriptions: [], closure: null, now: NOW })).toBeNull();
  });

  it('cancelling: every live plan is set to end → the latest period end', () => {
    const ending = creatorCoverageEnding({ subscriptions: [plan({ cancelAtPeriodEnd: true, currentPeriodEnd: at(5) }), plan({ cancelAtPeriodEnd: true, currentPeriodEnd: at(9) })], closure: null, now: NOW });
    expect(ending).toEqual({ reason: 'cancelling', endsOn: at(9) });
  });

  it('null when another live plan is not ending', () => {
    expect(creatorCoverageEnding({ subscriptions: [plan({ cancelAtPeriodEnd: true }), plan()], closure: null, now: NOW })).toBeNull();
  });

  it('lapsing: every live plan past due → period end + 7 days grace', () => {
    expect(creatorCoverageEnding({ subscriptions: [plan({ status: 'past_due', currentPeriodEnd: at(1) })], closure: null, now: NOW })).toEqual({ reason: 'lapsing', endsOn: at(8) });
  });

  it('closing: the account’s deletion day, or an earlier plan end', () => {
    expect(creatorCoverageEnding({ subscriptions: [], closure: { deleteAfter: at(30) }, now: NOW })).toEqual({ reason: 'closing', endsOn: at(30) });
    expect(creatorCoverageEnding({ subscriptions: [plan({ cancelAtPeriodEnd: true, currentPeriodEnd: at(12) })], closure: { deleteAfter: at(30) }, now: NOW })).toEqual({ reason: 'closing', endsOn: at(12) });
  });

  it('the Accountant plan never counts', () => {
    expect(creatorCoverageEnding({ subscriptions: [plan({ tier: 'ACCOUNTANT', cancelAtPeriodEnd: true })], closure: null, now: NOW })).toBeNull();
  });
});

async function harness() {
  const store = new MemoryLedgerStore();
  const outbox = new MemoryMailTransport(() => NOW);
  const mailer = createMailer({ transport: outbox, store, logger, now: () => NOW, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 5 } });
  let seq = 0;
  const person = async (locale: 'en' | 'ar' | 'he' = 'en') => {
    const { user } = await store.users.create({ email: `p${++seq}@studio.example`, displayName: `P${seq}`, passwordHash: 'x', locale, personal: { name: 'Personal', slug: `personal-${seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW });
    return user;
  };
  const creator = await person();
  const created = await store.organizations.createOwned(creator.id, { name: 'Studio', slug: 'studio-1', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: NOW }, 6, { actorId: creator.id, requestId: null });
  if (created.kind !== 'created') throw new Error('no profile');
  const organization = created.organization;
  const coOwn = async (userId: string) => {
    const audit = { organizationId: organization.id, actorType: 'ADMIN' as const, actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: userId, requestId: 'test' };
    expect((await store.memberships.grantOwner(userId, organization.id, NOW, 3, audit)).kind).toBe('granted');
  };
  const deps = { store, mailer, logger, signInLink: 'https://portal.example.test/' };
  return { store, outbox, creator, organization, person, coOwn, deps };
}

describe('warnCoOwners', () => {
  const ending = { reason: 'cancelling' as const, endsOn: at(9) };

  it('mails each co-owner once, in their language, never the creator', async () => {
    const h = await harness();
    const partner = await h.person('ar');
    await h.coOwn(partner.id);
    expect(await warnCoOwners(h.deps, h.creator.id, ending)).toBe(1);
    expect(h.outbox.list()).toHaveLength(1);
    expect(h.outbox.list()[0]).toMatchObject({ to: partner.email });
    // same day, same person: never twice (the same event arrives from a webhook and a reconcile)
    expect(await warnCoOwners(h.deps, h.creator.id, { reason: 'lapsing', endsOn: at(9) })).toBe(0);
    expect(h.outbox.list()).toHaveLength(1);
  });

  it('mails nobody when the profile has no co-owner', async () => {
    const h = await harness();
    expect(await warnCoOwners(h.deps, h.creator.id, ending)).toBe(0);
  });

  it('ignores a profile the creator only belongs to', async () => {
    const h = await harness();
    const other = await h.person();
    const partner = await h.person();
    const made = await h.store.organizations.createOwned(other.id, { name: 'Other', slug: 'other-1', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: NOW }, 6, { actorId: other.id, requestId: null });
    if (made.kind !== 'created') throw new Error('no profile');
    await h.store.memberships.grantOwner(h.creator.id, made.organization.id, NOW, 3, { organizationId: made.organization.id, actorType: 'ADMIN', actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: h.creator.id, requestId: 't' });
    await h.store.memberships.grantOwner(partner.id, made.organization.id, NOW, 3, { organizationId: made.organization.id, actorType: 'ADMIN', actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: partner.id, requestId: 't' });
    expect(await warnCoOwners(h.deps, h.creator.id, ending)).toBe(0);
  });
});

describe('coverageEndingForProfile', () => {
  it('shows a co-owner the creator’s closing, not the creator and not a continuing plan', async () => {
    const h = await harness();
    const partner = await h.person();
    await h.coOwn(partner.id);
    expect(await coverageEndingForProfile(h.store, h.organization, partner.id, NOW)).toBeNull();
    expect(await coverageEndingOf(h.store, h.creator.id, NOW, { deleteAfter: at(30) })).toEqual({ reason: 'closing', endsOn: at(30) });
    expect(await coverageEndingForProfile(h.store, h.organization, h.creator.id, NOW)).toBeNull();
  });
});
