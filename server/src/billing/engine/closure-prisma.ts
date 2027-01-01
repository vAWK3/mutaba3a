import { Prisma } from '@prisma/client';
import { dayOf, type Day } from './contract/calendar.js';
import type { BillTo, PayerLink, SoldTo, WantedLine } from './contract/engine/types.js';
import { anonymousBillTo, anonymousParty, decideSuiteClosure, detailsWithout, linksWithout, namesNobody, nothingKept, type SuiteClosure, type SuiteFootprint } from './closure.js';
import type { OrgState } from './ledger.js';
import { ENGINE_LOCK } from './prisma-store.js';

/** MUT-2653 (ADR-797): the account purge's side of the engine's tables. The rules are in `closure.ts`. */
type Db = Prisma.TransactionClient;

const uniq = <T>(xs: Iterable<T>): T[] => [...new Set(xs)];
const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const state = (o: { state: Prisma.JsonValue }) => o.state as unknown as Pick<OrgState, 'links' | 'lines' | 'counted' | 'soldTo' | 'billed'>;

export async function suiteFootprint(db: Db, userId: string, deletedOrgIds: readonly string[] = []): Promise<SuiteFootprint | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, emailVerifiedAt: true } });
  if (!user) return null;
  // Null compares equal to nothing in SQL, as intended.
  const email = user.emailVerifiedAt ? user.email.toLowerCase() : null;
  const linked = await db.barmajiyatIdentity.findUnique({ where: { userId }, select: { uid: true } });
  const uids = uniq([...(linked ? [linked.uid] : []), ...(email ? await db.suitePerson.findMany({ where: { email }, select: { uid: true } }) : []).map((p) => p.uid)]);
  const ids = (
    await db.$queryRaw<Array<{ id: string }>>`
      SELECT a."id" FROM "suite_accounts" a
      WHERE a."ownerUid" = ANY(${uids}::text[]) OR a."managers"::text[] && ${uids}::text[] OR lower(a."billTo"->>'email') = ${email}
         OR EXISTS (SELECT 1 FROM "suite_manager_invites" i WHERE i."accountId" = a."id" AND i."email" = ${email})`
  ).map((a) => a.id);
  const accounts = await db.suiteAccount.findMany({ where: { id: { in: ids } }, orderBy: { seq: 'asc' } });
  const own = accounts.filter((a) => uids.includes(a.ownerUid)).map((a) => a.id);
  const orgs = ids.length ? await db.suiteOrg.findMany({ where: { accountIds: { hasSome: ids } } }) : [];
  const charges = await db.suiteCharge.findMany({ where: { accountId: { in: ids } }, select: { accountId: true, line: true }, distinct: ['accountId', 'line'] });
  const documents = await db.suiteDocument.findMany({ where: { accountId: { in: ids } }, select: { accountId: true, lines: true } });
  const requests = await db.suitePayerRequest.findMany({ where: { OR: [...(email ? [{ email }] : []), { askedBy: { in: uids } }] } });
  const invites = await db.suiteManagerInvite.findMany({ where: { OR: [...(email ? [{ email }] : []), { accountId: { in: own } }] }, select: { id: true, accountId: true, email: true } });
  const [unfinished] = await db.$queryRaw<Array<{ n: bigint }>>`
    SELECT count(*) AS n FROM "suite_payments" p
    WHERE p."status" IN ('pending', 'held')
      AND (p."accountId" = ANY(${own}::text[]) OR p."command"->'person'->>'uid' = ANY(${uids}::text[]) OR lower(p."command"->'person'->>'email') = ${email}
        OR p."orgIds"::text[] && ${[...deletedOrgIds]}::text[] OR (p."command"->>'op' IN ('setPayer', 'createOrg') AND lower(p."command"->'args'->2->>'group') = ANY(${[...deletedOrgIds]}::text[]))
        OR EXISTS (SELECT 1 FROM "suite_orgs" o, jsonb_array_elements(coalesce(o."state"->'links', '[]'::jsonb)) l WHERE o."orgId"::text = ANY(p."orgIds"::text[]) AND lower(l->>'group') = ANY(${[...deletedOrgIds]}::text[]))
        OR EXISTS (SELECT 1 FROM "suite_documents" d WHERE d."id" = p."documentId" AND d."billToOf" = ANY(${[...deletedOrgIds]}::text[])))`;
  return {
    uids,
    email,
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, ownerUid: a.ownerUid, managers: a.managers, stripeCustomerId: a.stripeCustomerId, billToEmail: ((a.billTo as unknown as BillTo).email ?? '').toLowerCase(), hasCard: a.paymentMethod !== null })),
    orgs: orgs.map((o) => ({ orgId: o.orgId, links: state(o).links, lines: state(o).lines, counted: state(o).counted })),
    billed: [
      ...charges.flatMap((c) => (c.accountId !== null ? [{ accountId: c.accountId, line: c.line }] : [])),
      ...documents.flatMap((d) => (d.lines as unknown as Array<{ line: string }>).map((l) => ({ accountId: d.accountId, line: l.line }))),
    ],
    requests: requests.map((r) => ({ id: r.id, lines: (r.lines as unknown as WantedLine[]).map((l) => l.line) })),
    invites,
    unfinished: (unfinished?.n ?? 0n) > 0n,
  };
}

/** The decision as it stands, without writing. Null for an unknown user. */
export async function suiteClosureOf(db: Db, userId: string, at: Date, deletedOrgIds: readonly string[] = []): Promise<SuiteClosure | null> {
  const footprint = await suiteFootprint(db, userId, deletedOrgIds);
  return footprint && decideSuiteClosure(footprint, dayOf(at));
}

/**
 * Under the engine's own write lock, inside the purge's transaction, before the user row goes (the Identity link cascades
 * with it). Returns the decision it applied.
 */
export async function closeOutSuite(db: Db, userId: string, deletedOrgIds: readonly string[], at: Date): Promise<SuiteClosure | null> {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(${ENGINE_LOCK}::bigint)`;
  const d = await suiteClosureOf(db, userId, at, deletedOrgIds);
  if (!d) return null;
  await apply(db, d, deletedOrgIds, dayOf(at));
  return d;
}

async function apply(db: Db, d: SuiteClosure, deletedOrgIds: readonly string[], today: Day): Promise<void> {
  const touched = [...d.anonymize, ...d.remove];
  const gone = [...deletedOrgIds];
  const clients = gone.length ? (await db.$queryRaw<Array<{ id: string }>>`
    SELECT o."orgId"::text AS "id" FROM "suite_orgs" o WHERE EXISTS (SELECT 1 FROM jsonb_each(coalesce(o."state"->'billed', '{}'::jsonb)) b WHERE b.value->>'of' = ANY(${gone}::text[]))`).map((o) => o.id) : [];
  for (const o of touched.length || gone.length ? await db.suiteOrg.findMany({ where: { OR: [{ accountIds: { hasSome: touched } }, { orgId: { in: [...gone, ...clients] } }] } }) : []) {
    const links: PayerLink[] = linksWithout(state(o).links, d, today);
    await db.suiteOrg.update({ where: { orgId: o.orgId }, data: { state: json({ ...detailsWithout(state(o), gone.includes(o.orgId), d, gone), links }), accountIds: uniq(links.map((l) => l.accountId)) } });
  }
  // Who a bill was made out to, voided ones too.
  for (const i of await db.suiteDocument.findMany({ where: { OR: [{ accountId: { in: d.anonymize } }, { billToOf: { in: gone } }] }, select: { id: true, accountId: true, billToOf: true, billTo: true } }))
    if (i.billTo !== null && namesNobody({ accountId: i.accountId, of: i.billToOf }, d, gone)) await db.suiteDocument.update({ where: { id: i.id }, data: { billTo: json(anonymousParty(i.billTo as unknown as SoldTo)), billToOf: null } });
  // A finished payment needs none; one finished by a server from before kept it.
  await db.$executeRaw`UPDATE "suite_payments" SET "billTo" = NULL WHERE "status" IN ('paid', 'declined') AND "billTo" IS NOT NULL`;
  if (d.inviteIds.length) await db.suiteManagerInvite.deleteMany({ where: { id: { in: d.inviteIds } } });
  if (d.requestIds.length) await db.suitePayerRequest.deleteMany({ where: { id: { in: d.requestIds } } });
  if (d.remove.length) await db.suiteAccount.deleteMany({ where: { id: { in: d.remove } } });
  for (const a of await db.suiteAccount.findMany({ where: { id: { in: [...d.anonymize, ...d.release] } } })) {
    const billTo = a.billTo as unknown as BillTo;
    await db.suiteAccount.update({
      where: { id: a.id },
      data: d.anonymize.includes(a.id)
        ? { name: '', billTo: json(anonymousBillTo(billTo)), ownerUid: '', managers: [], paymentMethod: Prisma.DbNull, stripeCustomerId: null, carriedMinor: 0 }
        : { managers: a.managers.filter((m) => !d.uids.includes(m)), ...((billTo.email ?? '').toLowerCase() === d.email ? { billTo: json({ ...billTo, email: '' }) } : {}) },
    });
  }
  if (!d.keepPerson && d.uids.length) await db.suitePerson.deleteMany({ where: { uid: { in: d.uids } } });
  await db.$executeRaw`
    UPDATE "suite_payments" SET "command" = NULL
    WHERE "status" IN ('paid', 'declined') AND ("command"->'person'->>'uid' = ANY(${d.uids}::text[]) OR lower("command"->'person'->>'email') = ${d.email})`;
  // Replayed answers: a cache of 30 days that can hold the person's accounts and address.
  for (const needle of [...d.uids, ...(d.email ? [d.email] : []), ...deletedOrgIds]) await db.$executeRaw`DELETE FROM "suite_answers" WHERE strpos(lower("body"::text), lower(${needle})) > 0`;
  if (deletedOrgIds.length) {
    const orgIds = [...deletedOrgIds];
    await db.suitePayerRequest.deleteMany({ where: { orgId: { in: orgIds } } });
    const charged = new Set((await db.suiteCharge.findMany({ where: { orgId: { in: orgIds } }, select: { orgId: true }, distinct: ['orgId'] })).map((c) => c.orgId));
    const empty = (await db.suiteOrg.findMany({ where: { orgId: { in: orgIds } } })).filter((o) => !charged.has(o.orgId) && nothingKept(state(o))).map((o) => o.orgId);
    await db.suiteEvent.deleteMany({ where: { orgId: { in: empty } } });
    await db.suiteOrg.deleteMany({ where: { orgId: { in: empty } } });
  }
}
