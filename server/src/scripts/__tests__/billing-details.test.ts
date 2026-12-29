import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import type { IssuerDetailsInput } from '../../repositories/ports.js';
import { PrismaLedgerStore } from '../../repositories/prisma.js';
import { fillEmptyDrafts, needsDecision, parseGiven, prepareDrafts, readBusinesses, withCountries } from '../billing-details.js';

/** MUT-2418 (ADR-785): the by-hand report and drafts. The issuer's Israel is a column default, so it is never a source. */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const unique = () => Math.random().toString(36).slice(2, 10);
const at = new Date('2026-12-29T10:00:00Z');
const ISSUER: IssuerDetailsInput = {
  legalName: 'Farm Ltd', vatId: '123456782', vatIdScheme: 'IL_TAX_ID', country: 'IL', dealerType: 'LICENSED', address: null, city: null, phone: null, email: null, website: null,
  pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'ar', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true,
  defaultDocumentsPreference: 'ON_PAYMENT', offerSendAfterIssue: false, accent: null, signLine: false, signerName: null,
};

if (!url) {
  describe.skip('billing-details script (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const db = new PrismaClient({ datasources: { db: { url } } });
  const store = PrismaLedgerStore.connect(url);
  afterAll(async () => {
    await db.$disconnect();
    await store.disconnect();
  });

  async function business(options: { stripe?: string; engine?: string; address?: string; issuer?: boolean }) {
    const tag = unique();
    const { user } = await store.users.create({ email: `bd-${tag}@studio.ps`, displayName: 'Rana', passwordHash: null, locale: 'en', personal: { name: 'Personal', slug: `bd-p-${tag}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
    const made = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `bd-${tag}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at }, 6, { actorId: user.id, requestId: null });
    if (made.kind !== 'created') throw new Error(made.kind);
    const id = made.organization.id;
    if (options.address) await db.organization.update({ where: { id }, data: { addressLine1: '1 Road', city: 'Town', addressCountry: options.address } });
    if (options.stripe) await db.billingAccount.create({ data: { userId: user.id, stripeCustomerId: `cus_${tag}`, country: options.stripe, currency: 'USD' } });
    if (options.engine) {
      await db.barmajiyatIdentity.create({ data: { uid: `uid-${tag}`, userId: user.id, proof: 'EMAIL', linkedAt: at } });
      await db.suiteAccount.create({ data: { id: `acc-${tag}`, name: 'x', billTo: { legalName: 'x', email: 'x@x.ps', address: { country: options.engine } }, currency: 'USD', ownerUid: `uid-${tag}` } });
    }
    if (options.issuer) await store.issuing.putIssuer(id, ISSUER, null, at);
    return { id, personalId: (await db.organization.findFirstOrThrow({ where: { personalOwnerUserId: user.id } })).id };
  }

  it('drafts take the billing country, then the address, never the issuer’s; saved rows are left alone', async () => {
    const paying = await business({ stripe: 'GB', address: 'IL', issuer: true });
    const engine = await business({ engine: 'JO' });
    const split = await business({ stripe: 'GB', engine: 'JO' });
    const addressed = await business({ address: 'IL', issuer: true });
    const unknown = await business({ issuer: true });
    const agreed = await business({ stripe: 'IL', address: 'IL', issuer: true });
    const saved = await business({ stripe: 'IL' });
    await store.billingDetails.save({ organizationId: saved.id, details: { legalName: 'Mine', addressLine1: 'a', city: 'b', postalCode: null, country: 'EE', taxNumber: null }, expectedVersion: 0, userId: saved.id, at });

    const read = await readBusinesses(db);
    const of = (id: string) => read.find((r) => r.countries.organizationId === id)!;
    expect(of(paying.personalId)).toBeUndefined();
    expect([paying, engine, split, addressed, unknown, agreed].map((b) => needsDecision(of(b.id).countries))).toEqual([true, true, true, true, true, false]);

    const mine = read.filter((r) => [paying, engine, split, addressed, unknown, agreed, saved].some((b) => b.id === r.countries.organizationId));
    expect(await prepareDrafts(db, mine, at)).toBe(6);
    expect(await prepareDrafts(db, mine, at)).toBe(0);
    const row = (b: { id: string }) => store.billingDetails.get(b.id);
    expect(await row(paying)).toMatchObject({ country: 'GB', addressLine1: null, city: null, taxNumber: null, legalName: 'Farm Ltd', confirmedAt: null, version: 1 });
    expect(await row(engine)).toMatchObject({ country: 'JO', confirmedAt: null });
    expect(await row(split)).toMatchObject({ country: null });
    expect(await row(addressed)).toMatchObject({ country: 'IL', addressLine1: '1 Road', city: 'Town', taxNumber: '123456782' });
    expect(await row(unknown)).toMatchObject({ country: null, taxNumber: null });
    expect(await row(saved)).toMatchObject({ country: 'EE', legalName: 'Mine' });
  });

  it('a country given by hand goes only to listed businesses with none stored, unconfirmed and unlocked, and the owner can change it', async () => {
    const none = await business({ issuer: true });
    const earlier = await business({});
    const unlisted = await business({});
    const elsewhere = await business({ address: 'JO' });
    const split = await business({ stripe: 'GB', engine: 'JO' });
    const saved = await business({});
    await store.billingDetails.save({ organizationId: saved.id, details: { legalName: 'Mine', addressLine1: 'a', city: 'b', postalCode: null, country: 'EE', taxNumber: null }, expectedVersion: 0, userId: saved.id, at });
    const mine = async () => (await readBusinesses(db)).filter((r) => [none, earlier, unlisted, elsewhere, split, saved].some((b) => b.id === r.countries.organizationId));
    expect(await prepareDrafts(db, (await mine()).filter((r) => r.countries.organizationId === earlier.id), at)).toBe(1);

    const list = parseGiven(JSON.stringify({ [none.id]: 'IL', [earlier.id]: 'PS', [elsewhere.id]: 'IL', [saved.id]: 'IL' }));
    expect(() => parseGiven(JSON.stringify({ [none.id]: 'Israel' }))).toThrow(/ISO country code/);
    const given = withCountries(await mine(), list);
    expect(await prepareDrafts(db, given, at)).toBe(4);
    expect(await fillEmptyDrafts(db, given, list, at)).toBe(1);
    expect(await fillEmptyDrafts(db, given, list, at)).toBe(0);
    const row = (b: { id: string }) => store.billingDetails.get(b.id);
    expect(await row(none)).toMatchObject({ country: 'IL', confirmedAt: null, countryLockedAt: null });
    expect(await row(earlier)).toMatchObject({ country: 'PS', confirmedAt: null, countryLockedAt: null });
    expect(await row(unlisted)).toMatchObject({ country: null, confirmedAt: null });
    expect(await row(elsewhere)).toMatchObject({ country: 'JO' });
    expect(await row(split)).toMatchObject({ country: null });
    expect(await row(saved)).toMatchObject({ country: 'EE' });

    const draft = (await row(none))!;
    const changed = await store.billingDetails.save({ organizationId: none.id, details: { legalName: 'Farm Ltd', addressLine1: 'a', city: 'b', postalCode: null, country: 'GB', taxNumber: null }, expectedVersion: draft.version, userId: none.id, at });
    expect(changed.kind).toBe('saved');
  });
}
