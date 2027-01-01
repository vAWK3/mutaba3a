import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { mainOwnerOf } from '../co-owners.js';
import { isCountryCode } from '../countries.js';
import { isBusinessProfile } from '../personal-profile.js';
import { isReviewers } from '../reviewers.js';

/**
 * MUT-2418 (ADR-785): run by hand against the database, before the release that reads billing details.
 *
 *   npm run db:run -- npm run billing-details                      # read only: businesses whose countries differ or are missing
 *   npm run db:run -- npm run billing-details -- --prepare         # read only: also the drafts it would write
 *   npm run db:run -- npm run billing-details -- --prepare --yes   # writes an unconfirmed draft per business that has none
 *   … -- --prepare --countries=/abs/list.json [--yes]              # also gives each listed business ({"<id>": "IL"}) its country
 *
 * `--countries` is the operator's own knowledge of these businesses, given for one run (Basel, 2026-12-29); no code
 * assumes a country. The draft stays unconfirmed and unlocked, so the owner can change it. A listed business that has a
 * country stored keeps it and is named; one that isn't listed and has none stays empty until its owner fills the setup.
 *
 * A draft's country comes from the owner's billing account, then the Business details address, else it stays empty.
 * It is never taken from the issuer details, where Israel is a column default. A saved or prepared row is never touched.
 */
export interface BusinessCountries {
  organizationId: string;
  name: string;
  /** The owner's billing accounts' countries, one entry per distinct country. */
  billing: string[];
  address: string | null;
  issuer: string | null;
  hasIssued: boolean;
  hasBillingDetails: boolean;
}
export interface BillingDraft {
  organizationId: string;
  legalName: string | null;
  addressLine1: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  taxNumber: string | null;
}

/** True where the three countries are not all known and equal. */
export const needsDecision = (b: BusinessCountries): boolean => b.billing.length !== 1 || b.address !== b.billing[0] || b.issuer !== b.billing[0];

const PAGE = 500;

export async function readBusinesses(db: PrismaClient): Promise<Array<{ countries: BusinessCountries; draft: BillingDraft }>> {
  const out: Array<{ countries: BusinessCountries; draft: BillingDraft }> = [];
  // The list is read before the release that makes the table.
  const [table] = await db.$queryRaw<Array<{ there: boolean }>>`SELECT to_regclass('organization_billing_details') IS NOT NULL AS "there"`;
  for (let after: string | undefined; ; ) {
    const page = await db.organization.findMany({ orderBy: { id: 'asc' }, take: PAGE, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
    if (page.length === 0) return out;
    after = page.at(-1)!.id;
    const orgs = page.filter((o) => isBusinessProfile(o) && !isReviewers(o.id));
    const ids = orgs.map((o) => o.id);
    const owners = [...new Set(orgs.map(mainOwnerOf).filter((id): id is string => id !== null))];
    const [issuers, identities, stripe, links, issued, details] = await Promise.all([
      db.issuerDetails.findMany({ where: { organizationId: { in: ids } }, select: { organizationId: true, country: true, legalName: true, vatId: true } }),
      db.profileTaxIdentity.findMany({ where: { organizationId: { in: ids } }, select: { organizationId: true, legalName: true } }),
      db.billingAccount.findMany({ where: { userId: { in: owners } }, select: { userId: true, country: true } }),
      db.barmajiyatIdentity.findMany({ where: { userId: { in: owners } }, select: { userId: true, uid: true } }),
      db.issuedDocument.findMany({ where: { organizationId: { in: ids } }, distinct: ['organizationId'], select: { organizationId: true } }),
      table?.there ? db.organizationBillingDetails.findMany({ where: { organizationId: { in: ids } }, select: { organizationId: true } }) : [],
    ]);
    const engine = await db.suiteAccount.findMany({ where: { ownerUid: { in: links.map((l) => l.uid) } }, select: { ownerUid: true, billTo: true } });
    const userOf = new Map(links.map((l) => [l.uid, l.userId]));
    const billingOf = new Map<string, Set<string>>();
    const add = (userId: string | null | undefined, country: string | null | undefined) => {
      if (userId && country && isCountryCode(country)) billingOf.set(userId, (billingOf.get(userId) ?? new Set()).add(country));
    };
    for (const a of stripe) add(a.userId, a.country);
    for (const a of engine) add(userOf.get(a.ownerUid), (a.billTo as { address?: { country?: string } } | null)?.address?.country);
    const issuerOf = new Map(issuers.map((i) => [i.organizationId, i]));
    const identityOf = new Map(identities.map((i) => [i.organizationId, i]));
    const issuedIds = new Set(issued.map((d) => d.organizationId));
    const detailedIds = new Set(details.map((d) => d.organizationId));
    for (const o of orgs) {
      const issuer = issuerOf.get(o.id);
      const billing = [...(billingOf.get(mainOwnerOf(o) ?? '') ?? [])].sort();
      // Two billing accounts in two countries say nothing about this business: the address decides, else it stays empty.
      const country = billing.length === 1 ? billing[0]! : o.addressCountry && isCountryCode(o.addressCountry) ? o.addressCountry : null;
      const sameAddress = country !== null && o.addressCountry === country;
      out.push({
        countries: { organizationId: o.id, name: o.name, billing, address: o.addressCountry, issuer: issuer?.country ?? null, hasIssued: issuedIds.has(o.id), hasBillingDetails: detailedIds.has(o.id) },
        draft: {
          organizationId: o.id,
          legalName: (identityOf.get(o.id)?.legalName ?? issuer?.legalName ?? null)?.slice(0, 200) ?? null,
          // Lines and a tax number from another country would make a mixed address.
          addressLine1: sameAddress ? o.addressLine1 : null,
          city: sameAddress ? o.city : null,
          postalCode: sameAddress ? o.postalCode : null,
          country,
          taxNumber: issuer && issuer.country === country ? issuer.vatId : null,
        },
      });
    }
  }
}

/** Countries given by hand for one run: business id → country. */
export type GivenCountries = ReadonlyMap<string, string>;

export function parseGiven(json: string): GivenCountries {
  const read = JSON.parse(json) as Record<string, unknown>;
  for (const [id, country] of Object.entries(read)) {
    if (typeof country !== 'string' || !isCountryCode(country)) throw new Error(`--countries: ${id} needs an ISO country code`);
  }
  return new Map(Object.entries(read as Record<string, string>));
}

/** True where nothing stored names a country: no billing account, no address, and no issuer country but the given one (Israel is its column default). */
export const hasNoCountry = (b: BusinessCountries, draft: BillingDraft, given: string): boolean =>
  draft.country === null && b.billing.length === 0 && b.address === null && (b.issuer === null || b.issuer === given);

/** The same businesses, with the given country on the draft of each listed one that has none stored. */
export function withCountries(businesses: Awaited<ReturnType<typeof readBusinesses>>, given: GivenCountries): Awaited<ReturnType<typeof readBusinesses>> {
  return businesses.map((b) => {
    const country = given.get(b.countries.organizationId);
    return country && hasNoCountry(b.countries, b.draft, country) ? { ...b, draft: { ...b.draft, country } } : b;
  });
}

/** Gives the listed countries to drafts written earlier with none. Never a confirmed row, nor one that has a country. */
export async function fillEmptyDrafts(db: PrismaClient, businesses: Awaited<ReturnType<typeof readBusinesses>>, given: GivenCountries, at: Date = new Date()): Promise<number> {
  let filled = 0;
  for (const { countries: b, draft } of businesses) {
    if (!b.hasBillingDetails || draft.country === null || given.get(b.organizationId) !== draft.country) continue;
    filled += (await db.organizationBillingDetails.updateMany({ where: { organizationId: b.organizationId, country: null, confirmedAt: null, countryLockedAt: null }, data: { country: draft.country, updatedAt: at, version: { increment: 1 } } })).count;
  }
  return filled;
}

/** Writes the drafts of businesses with no billing details; returns how many. Safe to run again. */
export async function prepareDrafts(db: PrismaClient, businesses: Awaited<ReturnType<typeof readBusinesses>>, at: Date = new Date()): Promise<number> {
  let written = 0;
  const missing = businesses.filter((b) => !b.countries.hasBillingDetails).map((b) => ({ ...b.draft, createdAt: at, updatedAt: at }));
  for (let i = 0; i < missing.length; i += PAGE) written += (await db.organizationBillingDetails.createMany({ data: missing.slice(i, i + PAGE), skipDuplicates: true })).count;
  return written;
}

const isMain = /billing-details\.[tj]s$/.test(process.argv[1] ?? '');
if (isMain) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('billing-details: DATABASE_URL is not set (run it through `npm run db:run --`)');
    process.exit(1);
  }
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const prepare = process.argv.includes('--prepare');
    const file = process.argv.find((a) => a.startsWith('--countries='))?.slice('--countries='.length);
    if (file !== undefined && !prepare) throw new Error('--countries goes with --prepare');
    const given = file === undefined ? null : parseGiven(readFileSync(file, 'utf8'));
    const read = await readBusinesses(db);
    const businesses = given ? withCountries(read, given) : read;
    const filled = new Set(given ? read.filter((b) => given.has(b.countries.organizationId) && hasNoCountry(b.countries, b.draft, given.get(b.countries.organizationId)!)).map((b) => b.countries.organizationId) : []);
    const open = businesses.filter((b) => needsDecision(b.countries));
    for (const { countries: b, draft } of open) {
      const outcome = b.hasBillingDetails ? 'exists' : (draft.country ?? 'empty');
      console.log(`${b.organizationId}  ${b.name}  billing=${b.billing.join('+') || '-'}  address=${b.address ?? '-'}  issuer=${b.issuer ?? '-'}  issued=${b.hasIssued ? 'yes' : 'no'}${prepare ? `  draft=${outcome}${filled.has(b.organizationId) ? ' (given)' : ''}` : ''}`);
    }
    console.log(`${businesses.length} businesses, ${open.length} with countries that differ or are missing`);
    if (given) {
      const by = new Map<string, number>();
      for (const id of filled) by.set(given.get(id)!, (by.get(given.get(id)!) ?? 0) + 1);
      console.log(`given by the list: ${[...by].map(([c, n]) => `${c} ${n}`).join(', ') || 'none'}; ${businesses.filter((b) => b.draft.country === null).length} stay empty`);
      const skipped = [...given.keys()].filter((id) => !filled.has(id));
      if (skipped.length > 0) console.log(`listed but not given (gone, or a country is stored): ${skipped.join(', ')}`);
    }
    if (prepare) {
      const waiting = businesses.filter((b) => !b.countries.hasBillingDetails).length;
      if (!process.argv.includes('--yes')) console.log(`drafts to write: ${waiting} (nothing written; add --yes)`);
      else {
        console.log(`drafts written: ${await prepareDrafts(db, businesses)}`);
        if (given) console.log(`empty drafts given a country: ${await fillEmptyDrafts(db, businesses, given)}`);
      }
    }
  } finally {
    await db.$disconnect();
  }
}
