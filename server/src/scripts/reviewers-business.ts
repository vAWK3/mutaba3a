import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { PrismaClient } from '@prisma/client';
import type { BillingDetailsInput } from '../billing-details/records.js';
import { addressColumnsFor } from '../organization-address.js';
import { REVIEWERS_PROFILE_ID } from '../reviewers.js';

/**
 * MTHOOL-381, MUT-2554 (Basel, 2027-01-02): the store reviewers' business, "Demo Bakery (DEMO)", is a UK business. This
 * gives it a made-up London address (country GB) and Europe/London, and shows who owns it and what is billed for it. It
 * touches that one business and nothing else. Give it its owner first (`partner:owners`).
 *
 *   npm run db:run -- npm run reviewers:address             # dry run: writes nothing
 *   npm run db:run -- npm run reviewers:address -- --apply
 *
 * GB changes its rules: no Israeli VAT, Tax Authority, payroll or export, and, while CORE_INVOICING is off, no
 * invoicing either (the portal refuses such a country for that reason). Basel asked for GB on this business all the same.
 * Refused once it has issued a document. Output is ids, counts and this made-up address only.
 */
export { REVIEWERS_PROFILE_ID };
export const LONDON = { addressLine1: '1 Sample Street', city: 'London', postalCode: 'E0 0AA', country: 'GB' } as const;
export const LONDON_ZONE = 'Europe/London';
const TAG = '[reviewers:address]';

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { apply: { type: 'boolean', default: false } }, strict: true });
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  const db = new PrismaClient({ datasourceUrl: url });
  const id = REVIEWERS_PROFILE_ID;
  try {
    const organization = await db.organization.findUnique({ where: { id }, select: { name: true, timezone: true, ownerUserId: true } });
    if (!organization) {
      console.error(`${TAG} no such business`);
      return 1;
    }
    const owner = organization.ownerUserId;
    const ofIt = { OR: [{ organizationId: id }, ...(owner ? [{ userId: owner }] : [])] };
    const [memberships, subscriptions, accounts, invoices, grants, current, issued] = await Promise.all([
      db.membership.findMany({ where: { organizationId: id }, select: { userId: true, role: true } }),
      db.billingSubscription.count({ where: { OR: [{ organizationId: id }, ...(owner ? [{ billingAccount: { userId: owner } }] : [])] } }),
      owner ? db.billingAccount.count({ where: { userId: owner } }) : 0,
      owner ? db.billingInvoice.count({ where: { userId: owner } }) : 0,
      db.entitlementGrant.count({ where: ofIt }),
      store.billingDetails.get(id),
      db.issuedDocument.count({ where: { organizationId: id } }),
    ]);
    console.log(`${TAG} business ${id}: owner ${owner ?? 'none'}; members ${memberships.map((m) => `${m.userId} ${m.role}`).join(', ') || 'none'}`);
    console.log(`${TAG} billing for it or its owner: subscriptions ${subscriptions}, billing accounts ${accounts}, invoices ${invoices}, grants ${grants}`);
    console.log(`${TAG} now: country ${current?.country ?? 'none'}${current?.confirmedAt ? ' (confirmed)' : ''}, time zone ${organization.timezone}`);
    console.log(`${TAG} to be: ${LONDON.addressLine1}, ${LONDON.city} ${LONDON.postalCode}, ${LONDON.country}; time zone ${LONDON_ZONE}`);
    console.log(`${TAG} documents it has issued: ${issued}`);
    if (issued > 0) {
      console.error(`${TAG} refused: it has issued documents, so its country stays; nothing written`);
      return 1;
    }
    if (!owner) {
      console.error(`${TAG} refused: it has no owner yet (partner:owners)`);
      return values.apply ? 1 : 0;
    }
    if (!values.apply) {
      console.log(`${TAG} dry run: nothing written. Add --apply to write.`);
      return 0;
    }
    const details: BillingDetailsInput = { legalName: current?.legalName ?? organization.name, ...LONDON, taxNumber: current?.taxNumber ?? null };
    const result = await store.billingDetails.save({ organizationId: id, details, expectedVersion: current?.version ?? 0, userId: owner, at: new Date() });
    if (result.kind !== 'saved') {
      console.error(`${TAG} refused: ${result.kind === 'country_locked' ? 'its country is locked by an issued document' : 'it changed meanwhile, run again'}; nothing written`);
      return 1;
    }
    await store.audit.append({ organizationId: id, actorType: 'SYSTEM', actorId: null, action: 'billing_details.confirmed', entityType: 'billing_details', entityId: id, metadata: { fields: ['addressLine1', 'city', 'postalCode', 'country'], country: LONDON.country, via: 'reviewers:address' }, requestId: null });
    // The address documents and partner apps read, with the issuer's copy.
    const columns = addressColumnsFor({ line1: LONDON.addressLine1, city: LONDON.city, postalCode: LONDON.postalCode, country: LONDON.country });
    if ((await store.issuing.reconcileIdentity(id, { identity: null, address: columns, copy: { address: LONDON.addressLine1, city: LONDON.city } }, new Date())) === 'stale') {
      console.error(`${TAG} the address changed meanwhile, run again`);
      return 1;
    }
    await db.organization.update({ where: { id }, data: { timezone: LONDON_ZONE, version: { increment: 1 } } });
    console.log(`${TAG} written`);
    return 0;
  } finally {
    await db.$disconnect();
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
