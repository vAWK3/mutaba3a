import { PrismaClient } from '@prisma/client';
import { mainOwnerOf } from '../co-owners.js';
import { isCountryCode } from '../countries.js';
import { isBusinessProfile } from '../personal-profile.js';

/**
 * MUT-2418 (ADR-785): run by hand against the database, before the release that reads billing details.
 *
 *   npm run db:run -- npm run billing-details                      # read only: businesses whose countries differ or are missing
 *   npm run db:run -- npm run billing-details -- --prepare         # read only: also the drafts it would write
 *   npm run db:run -- npm run billing-details -- --prepare --yes   # writes an unconfirmed draft per business that has none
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
    const orgs = page.filter((o) => isBusinessProfile(o));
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
    const businesses = await readBusinesses(db);
    const open = businesses.filter((b) => needsDecision(b.countries));
    for (const { countries: b, draft } of open) {
      console.log(`${b.organizationId}  ${b.name}  billing=${b.billing.join('+') || '-'}  address=${b.address ?? '-'}  issuer=${b.issuer ?? '-'}  issued=${b.hasIssued ? 'yes' : 'no'}${process.argv.includes('--prepare') ? `  draft=${b.hasBillingDetails ? 'exists' : (draft.country ?? 'empty')}` : ''}`);
    }
    console.log(`${businesses.length} businesses, ${open.length} with countries that differ or are missing`);
    if (process.argv.includes('--prepare')) {
      const waiting = businesses.filter((b) => !b.countries.hasBillingDetails).length;
      console.log(process.argv.includes('--yes') ? `drafts written: ${await prepareDrafts(db, businesses)}` : `drafts to write: ${waiting} (nothing written; add --yes)`);
    }
  } finally {
    await db.$disconnect();
  }
}
