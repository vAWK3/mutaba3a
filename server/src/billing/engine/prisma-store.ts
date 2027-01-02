import { Prisma, PrismaClient } from '@prisma/client';
import { SENTRY_RULES } from '../../observability/sentry-rules.js';
import type { Month } from './contract/calendar.js';
import type { BillTo, EngineEvent, PaymentMethod, SoldTo, WantedLine } from './contract/engine/types.js';
import { addressOf, chargeKey, discountOn, emptyOrg, emptyState, type Account, type DueStatus, type OrgState, type OwnCharge, type OwnDocument, type State } from './ledger.js';
import type { Answer, EngineStore, EngineTx, Payment, PaymentLine, QueuedEvent, Scope, StoredCommand } from './store.js';

/** One lock for every write of the engine: it writes a few rows, and never while Stripe is asked. */
export const ENGINE_LOCK = 2571;
const WRITE = { maxWait: 10_000, timeout: 30_000 } as const;
type Db = Prisma.TransactionClient;

const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uniq = <T>(xs: Iterable<T>): T[] => [...new Set(xs)];

export class PrismaEngineStore implements EngineStore {
  constructor(private readonly prisma: PrismaClient) {}
  static connect(databaseUrl: string): PrismaEngineStore {
    return new PrismaEngineStore(new PrismaClient({ datasources: { db: { url: databaseUrl } }, errorFormat: SENTRY_RULES.serverPrismaErrorFormat }));
  }
  async disconnect(): Promise<void> { await this.prisma.$disconnect(); }

  write<T>(fn: (tx: EngineTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (db) => {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(${ENGINE_LOCK}::bigint)`;
      return fn(txOf(db));
    }, WRITE);
  }
  /** One moment of the database, though it takes several queries. */
  read(scope: Scope): Promise<State> {
    return this.prisma.$transaction((db) => load(db, scope), { ...WRITE, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async orgs(ids: readonly string[]) {
    return new Map((await this.prisma.suiteOrg.findMany({ where: { orgId: { in: [...ids] } } })).map((o) => [o.orgId, orgOf(o)]));
  }
  async payment(id: string) { return paymentOf(await this.prisma.suitePayment.findUnique({ where: { id } })); }
  async waitingPayments(before: Date) {
    return (await this.prisma.suitePayment.findMany({ where: { status: 'pending', createdAt: { lte: before } }, orderBy: { createdAt: 'asc' } })).map((p) => paymentOf(p)!);
  }
  async heldPayments() {
    return (await this.prisma.suitePayment.findMany({ where: { OR: [{ status: 'held' }, { status: 'pending', stripeInvoiceId: { not: null } }] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map((p) => paymentOf(p)!);
  }
  async behind(day: string, limit: number) {
    const rows = await this.prisma.$queryRaw<{ orgId: string }[]>`
      SELECT o."orgId"::text AS "orgId" FROM "suite_orgs" o
      WHERE o."day" < ${day} AND NOT EXISTS (
        SELECT 1 FROM "suite_payments" p WHERE p."status" = 'pending' AND p."kind" = 'step' AND o."orgId"::text = ANY (p."orgIds"))
      ORDER BY o."day", o."orgId" LIMIT ${limit}`;
    return rows.map((r) => r.orgId);
  }
  async toCollect(day: string, orgId?: string) {
    const mine = orgId === undefined ? undefined : uniq((await this.prisma.suiteCharge.findMany({ where: { orgId, status: { not: 'paid' } }, select: { invoiceId: true } })).flatMap((c) => c.invoiceId ?? []));
    return this.prisma.suiteDocument.findMany({
      where: { paymentId: null, OR: [{ status: 'due' }, { status: 'open', tryOn: { lte: day } }], ...(mine ? { id: { in: mine } } : {}) },
      select: { id: true, issuedOn: true, status: true }, orderBy: [{ issuedOn: 'asc' }, { id: 'asc' }],
    });
  }
  async orgIdsAfter(cursor: string | undefined, limit: number) {
    return (await this.prisma.suiteOrg.findMany({ ...(cursor !== undefined ? { where: { orgId: { gt: cursor } } } : {}), select: { orgId: true }, orderBy: { orgId: 'asc' }, take: limit })).map((o) => o.orgId);
  }
  /** Organizations by id whose owner has, or had, a plan, a grant or a trial, or that have something switched on. */
  async planOrgIdsAfter(cursor: string | undefined, limit: number): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT o."id"::text AS "id" FROM "organizations" o
      LEFT JOIN "users" u ON u."id" = COALESCE(o."personalOwnerUserId", o."ownerUserId")
      WHERE o."id" > ${cursor ?? '00000000-0000-0000-0000-000000000000'}::uuid AND (
        u."trialStartedAt" IS NOT NULL
        OR EXISTS (SELECT 1 FROM "profile_entitlements" e WHERE e."organizationId" = o."id")
        OR EXISTS (SELECT 1 FROM "entitlement_grants" g WHERE g."organizationId" = o."id" OR g."userId" = u."id")
        OR EXISTS (SELECT 1 FROM "billing_subscriptions" s JOIN "billing_accounts" a ON a."id" = s."billingAccountId" WHERE s."organizationId" = o."id" OR a."userId" = u."id"))
      ORDER BY o."id" LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }
  async countedOrgIds() { return (await this.prisma.suiteOrg.findMany({ where: { counted: true }, select: { orgId: true }, orderBy: { orgId: 'asc' } })).map((o) => o.orgId); }
  async unsentEvents(now: Date, limit: number): Promise<QueuedEvent[]> {
    const rows = await this.prisma.suiteEvent.findMany({ where: { sentAt: null, nextAt: { lte: now } }, orderBy: [{ at: 'asc' }, { orgId: 'asc' }, { version: 'asc' }], take: limit });
    return rows.map((e) => ({ id: e.id, type: e.type as EngineEvent['type'], orgId: e.orgId, version: e.version, at: e.at.toISOString(), tries: e.tries }));
  }
  async eventSent(id: string, at: Date) { await this.prisma.suiteEvent.update({ where: { id }, data: { sentAt: at, tries: { increment: 1 } } }); }
  async eventFailed(id: string, nextAt: Date) { await this.prisma.suiteEvent.update({ where: { id }, data: { nextAt, tries: { increment: 1 } } }); }
  async prune(before: Date) {
    await this.prisma.suiteAnswer.deleteMany({ where: { createdAt: { lt: before } } });
    await this.prisma.suiteEvent.deleteMany({ where: { sentAt: { lt: before } } });
  }
}

const txOf = (db: Db): EngineTx => ({
  load: (scope) => load(db, scope),
  save: (before, after, now) => save(db, before, after, now),
  answer: async (key) => {
    const a = await db.suiteAnswer.findUnique({ where: { key } });
    return a && { hash: a.hash, status: a.status, body: a.body };
  },
  keepAnswer: async (key, hash, a: Answer, now) => { await db.suiteAnswer.create({ data: { key, hash, status: a.status, body: json(a.body), createdAt: now } }); },
  payment: async (id) => paymentOf(await db.suitePayment.findUnique({ where: { id } })),
  putPayment: async (p) => {
    const { id, ...rest } = p;
    const data = { ...rest, command: p.command === null ? Prisma.DbNull : json(p.command), lines: json(p.lines), billTo: p.billTo ? json(p.billTo) : Prisma.DbNull };
    await db.suitePayment.upsert({ where: { id }, create: { id, ...data }, update: data });
  },
  waiting: async ({ orgIds, accountIds, group }) =>
    (await db.suitePayment.findMany({ where: { OR: [{ status: 'pending', accountId: { in: [...accountIds] } }, ...(group !== undefined ? [{ status: 'pending', command: { path: ['args', '2', 'group'], equals: group } }] : []), { status: { in: ['pending', 'held'] }, orgIds: { hasSome: [...orgIds] } }] }, orderBy: { createdAt: 'asc' } })).map((p) => paymentOf(p)!),
  note: async ({ orgIds, action, paymentId, reason, facts }, now) => {
    const known = await db.organization.findMany({ where: { id: { in: [...orgIds] } }, select: { id: true } });
    if (!known.length) throw new Error('no organization of this payment has an audit log');
    await db.auditEvent.createMany({ data: known.map((o) => ({ organizationId: o.id, actorType: 'ADMIN' as const, actorId: null, action, entityType: 'suite_payment', entityId: paymentId, metadata: json({ ...facts, reason }), requestId: null, createdAt: now })) });
  },
});

function paymentOf(p: Prisma.SuitePaymentGetPayload<object> | null): Payment | null {
  return p && { ...p, kind: p.kind as Payment['kind'], status: p.status as Payment['status'], command: p.command as unknown as StoredCommand | null, lines: p.lines as unknown as PaymentLine[], billTo: p.billTo as unknown as SoldTo | null };
}

/**
 * The part of the state a call needs. Every document that can still change comes with all its charges, other organizations'
 * too: its sums are made from them.
 */
async function load(db: Db, scope: Scope): Promise<State> {
  const s = emptyState();
  const full = new Set(scope.orgIds ?? []);
  /** Accounts asked for by name: with everything they pay for. */
  const asked = new Set(scope.accountIds ?? []);
  const accountIds = new Set<string>(asked);
  const months = scope.documents !== undefined && scope.documents !== 'all' ? (scope.documents as Month) : undefined;

  if (scope.uid !== undefined)
    for (const a of await db.suiteAccount.findMany({ where: { OR: [{ ownerUid: scope.uid }, { managers: { has: scope.uid } }] }, select: { id: true } })) { asked.add(a.id); accountIds.add(a.id); }

  const named = scope.documentIds?.length ? await db.suiteDocument.findMany({ where: { id: { in: [...scope.documentIds] } }, select: { id: true, accountId: true } }) : [];
  for (const d of named) accountIds.add(d.accountId);
  if (named.length) for (const c of await db.suiteCharge.findMany({ where: { invoiceId: { in: named.map((d) => d.id) } }, select: { orgId: true }, distinct: ['orgId'] })) full.add(c.orgId);

  const email = scope.email?.toLowerCase();
  const requests = await db.suitePayerRequest.findMany({ where: { OR: [{ orgId: { in: [...full] } }, ...(email !== undefined ? [{ email }] : [])] }, orderBy: { seq: 'asc' } });
  for (const r of requests) {
    full.add(r.orgId);
    s.requests[r.id] = { id: r.id, orgId: r.orgId, email: r.email, lines: r.lines as unknown as WantedLine[], askedBy: r.askedBy, expiresAt: r.expiresAt.toISOString() };
  }
  const invites = await db.suiteManagerInvite.findMany({ where: { OR: [{ accountId: { in: [...asked] } }, ...(email !== undefined ? [{ email }] : [])] }, orderBy: { seq: 'asc' } });
  for (const { seq: _, ...i } of invites) { accountIds.add(i.accountId); s.invites[i.id] = i; }

  const orgs = await db.suiteOrg.findMany({ where: { OR: [{ orgId: { in: [...full] } }, ...(asked.size ? [{ accountIds: { hasSome: [...asked] } }] : [])] }, orderBy: { orgId: 'asc' } });
  for (const o of orgs) {
    s.orgs[o.orgId] = orgOf(o);
    for (const id of o.accountIds) accountIds.add(id);
  }
  // Who a bill is made out to: the paying firm's own organization, and for a firm's own change, every client it pays for.
  const firms = uniq([...(scope.groupIds ?? []), ...orgs.flatMap((o) => s.orgs[o.orgId]!.links.flatMap((l) => l.group ?? []))].map((id) => id.toLowerCase())).filter((id) => UUID.test(id) && !s.orgs[id]);
  const others = [
    ...(firms.length ? await db.suiteOrg.findMany({ where: { orgId: { in: firms } }, orderBy: { orgId: 'asc' } }) : []),
    ...(scope.clientsOf !== undefined ? await db.suiteOrg.findMany({ where: { state: { path: ['links'], array_contains: [{ group: scope.clientsOf }] } }, orderBy: { orgId: 'asc' } }) : []),
  ];
  for (const o of others) {
    s.orgs[o.orgId] ??= orgOf(o);
    for (const id of o.accountIds) accountIds.add(id);
  }

  const accounts = await db.suiteAccount.findMany({ where: { id: { in: [...accountIds] } }, orderBy: { seq: 'asc' } });
  for (const { createdAt: _, seq: _seq, ...a } of accounts) s.accounts[a.id] = { ...a, billTo: a.billTo as unknown as BillTo, paymentMethod: a.paymentMethod as unknown as PaymentMethod | null } satisfies Account;

  const uids = uniq([...accounts.flatMap((a) => [a.ownerUid, ...a.managers]), ...(scope.uid !== undefined ? [scope.uid] : [])]);
  for (const p of await db.suitePerson.findMany({ where: { OR: [{ uid: { in: uids } }, ...(email !== undefined ? [{ email }] : [])] } })) s.emails[p.uid] = p.email;

  // Charges: the organizations' own, and what the named accounts have not paid.
  const mine = await db.suiteCharge.findMany({ where: { OR: [{ orgId: { in: [...full] } }, { accountId: { in: [...asked] }, status: { not: 'paid' } }] } });
  const live = uniq([...named.map((d) => d.id), ...mine.flatMap((c) => (c.status !== 'paid' && c.invoiceId !== null ? [c.invoiceId] : []))]);
  const documents = await db.suiteDocument.findMany({
    where: {
      OR: [
        { id: { in: live } },
        // A new charge may join today's document.
        { accountId: { in: [...accountIds] }, status: 'due' },
        ...(scope.documents !== undefined ? [{ ...(asked.size ? { accountId: { in: [...asked] } } : { id: { in: uniq(mine.flatMap((c) => c.invoiceId ?? [])) } }), ...(months !== undefined ? { period: months } : {}) }] : []),
      ],
    },
    orderBy: [{ issuedOn: 'asc' }, { id: 'asc' }],
  });
  for (const d of documents) s.invoices[d.id] = documentOf(d, s.accounts[d.accountId]);
  // A list of every document shows the lines kept on it; anything else may add a document up again.
  const whole = scope.documents === 'all' ? documents.filter((d) => d.status === 'due' || live.includes(d.id)) : documents;
  const rest = whole.length ? await db.suiteCharge.findMany({ where: { invoiceId: { in: whole.map((d) => d.id) } } }) : [];
  for (const c of [...mine, ...rest].sort((a, b) => (chargeKey(a) < chargeKey(b) ? -1 : 1))) s.charges[chargeKey(c)] = chargeOf(c);
  return s;
}

const orgOf = (o: Prisma.SuiteOrgGetPayload<object>): OrgState => ({ ...emptyOrg(o.day), ...(o.state as unknown as OrgState), covered: [], granted: [], day: o.day, version: o.version });

function chargeOf(c: Prisma.SuiteChargeGetPayload<object>): OwnCharge {
  return {
    orgId: c.orgId, line: c.line, month: c.month, ...(c.part > 1 ? { part: c.part } : {}), accountId: c.accountId, currency: c.currency, amountMinor: c.amountMinor, taxMinor: c.taxMinor, totalMinor: c.totalMinor,
    ...(c.quantity !== null ? { quantity: c.quantity } : {}), ...(c.unitMinor !== null ? { unitMinor: c.unitMinor } : {}), ...(c.minimumMinor !== null ? { minimumMinor: c.minimumMinor } : {}), ...(c.fromDay !== null ? { from: c.fromDay } : {}), ...(c.toDay !== null ? { to: c.toDay } : {}), ...(c.through !== null ? { through: c.through } : {}),
    ...(c.discountPercent !== null && c.discountMinor !== null ? { discount: { percent: c.discountPercent, amountMinor: c.discountMinor } } : {}),
    status: c.status as DueStatus, invoiceId: c.invoiceId,
  };
}
const chargeRow = (c: OwnCharge) => ({
  accountId: c.accountId, currency: c.currency, amountMinor: c.amountMinor, taxMinor: c.taxMinor, totalMinor: c.totalMinor,
  quantity: c.quantity ?? null, unitMinor: c.unitMinor ?? null, minimumMinor: c.minimumMinor ?? null, fromDay: c.from ?? null, toDay: c.to ?? null, through: c.through ?? null, discountPercent: c.discount?.percent ?? null, discountMinor: c.discount?.amountMinor ?? null, status: c.status, invoiceId: c.invoiceId,
});
/** `account`: whose address a document written by a server before port 0.15.0 was made out to. */
function documentOf({ group, paymentId, tryOn, stripeInvoiceId, status, issuer, billTo, billToOf, provider, seller, issuedBy, lines, carriedMinor, ...d }: Prisma.SuiteDocumentGetPayload<object>, account: Account | undefined): OwnDocument {
  // Not a column: the lines kept on it say it.
  const discountMinor = discountOn(lines as unknown as OwnDocument['lines']);
  return {
    ...d, ...(group !== null ? { group } : {}), status: status as OwnDocument['status'], issuer, billTo: (billTo as unknown as SoldTo | null) ?? (account ? addressOf(account.billTo) : { legalName: '', address: { country: '' } }),
    ...(billToOf !== null ? { billToOf } : {}), ...(carriedMinor > 0 ? { carriedMinor } : {}), provider: provider ?? 'stripe', seller: seller ?? 'Barmajiyat Ltd', issuedBy: (issuedBy as OwnDocument['issuedBy'] | null) ?? (issuer === 'mtb3a' ? 'mtb3a' : 'provider'), lines: lines as unknown as OwnDocument['lines'],
    ...(discountMinor > 0 ? { discountMinor } : {}), ...(paymentId !== null ? { paymentId } : {}), ...(tryOn !== null ? { tryOn } : {}), ...(stripeInvoiceId !== null ? { stripeInvoiceId } : {}),
  };
}
const documentRow = ({ id: _, discountMinor: _off, group, paymentId, tryOn, stripeInvoiceId, billTo, lines, ...d }: OwnDocument) =>
  ({ ...d, billTo: json(billTo), group: group ?? null, paymentId: paymentId ?? null, tryOn: tryOn ?? null, stripeInvoiceId: stripeInvoiceId ?? null, lines: json(lines) });

/** What a call changed, row by row. */
function changes<T>(before: Record<string, T>, after: Record<string, T>): { made: [string, T][]; changed: [string, T][]; gone: string[] } {
  const made: [string, T][] = [], changed: [string, T][] = [];
  for (const [k, v] of Object.entries(after)) {
    if (!Object.hasOwn(before, k)) made.push([k, v]);
    else if (JSON.stringify(before[k]) !== JSON.stringify(v)) changed.push([k, v]);
  }
  return { made, changed, gone: Object.keys(before).filter((k) => !Object.hasOwn(after, k)) };
}

async function save(db: Db, before: State, after: State, now: Date): Promise<void> {
  const accounts = changes(before.accounts, after.accounts);
  const accountRow = ({ id: _, ...a }: Account) => ({ ...a, billTo: json(a.billTo), paymentMethod: a.paymentMethod === null ? Prisma.DbNull : json(a.paymentMethod) });
  for (const [id, a] of accounts.made) await db.suiteAccount.create({ data: { id, ...accountRow(a), createdAt: now } });
  for (const [id, a] of accounts.changed) await db.suiteAccount.update({ where: { id }, data: accountRow(a) });

  const people = changes(before.emails, after.emails);
  if (people.gone.length) await db.suitePerson.deleteMany({ where: { uid: { in: people.gone } } });
  for (const [uid, email] of [...people.made, ...people.changed]) await db.suitePerson.upsert({ where: { uid }, create: { uid, email }, update: { email } });

  const bare = (orgs: State['orgs']) => Object.fromEntries(Object.entries(orgs).map(([id, o]) => [id, { ...o, covered: [], granted: [], behind: undefined }]));
  const orgs = changes(bare(before.orgs), bare(after.orgs));
  for (const [orgId, o] of [...orgs.made, ...orgs.changed]) {
    const { covered: _c, granted: _g, behind: _b, day, version, ...state } = o;
    const row = { day, version, state: json(state), accountIds: uniq(o.links.map((l) => l.accountId)), counted: [...o.lines, ...o.counted].some((l) => l.kind === 'per_unit') };
    await db.suiteOrg.upsert({ where: { orgId }, create: { orgId, ...row }, update: row });
  }

  const requests = changes(before.requests, after.requests);
  if (requests.gone.length) await db.suitePayerRequest.deleteMany({ where: { id: { in: requests.gone } } });
  for (const [, r] of requests.made) await db.suitePayerRequest.create({ data: { ...r, lines: json(r.lines), expiresAt: new Date(r.expiresAt) } });

  const invites = changes(before.invites, after.invites);
  if (invites.gone.length) await db.suiteManagerInvite.deleteMany({ where: { id: { in: invites.gone } } });
  if (invites.made.length) await db.suiteManagerInvite.createMany({ data: invites.made.map(([, i]) => i) });

  const documents = changes(before.invoices, after.invoices);
  if (documents.made.length) await db.suiteDocument.createMany({ data: documents.made.map(([id, d]) => ({ id, ...documentRow(d) })) });
  for (const [id, d] of documents.changed) await db.suiteDocument.update({ where: { id }, data: documentRow(d) });

  // A second row for one organization, line, month and part fails here; only a pack has parts past the first.
  const charges = changes(before.charges, after.charges);
  if (charges.made.length) await db.suiteCharge.createMany({ data: charges.made.map(([, c]) => ({ orgId: c.orgId, line: c.line, month: c.month, part: c.part ?? 1, ...chargeRow(c) })) });
  // MUT-2885: a charge that was never asked for can be taken back.
  for (const key of charges.gone) { const c = before.charges[key]!; await db.suiteCharge.delete({ where: { orgId_line_month_part: { orgId: c.orgId, line: c.line, month: c.month, part: c.part ?? 1 } } }); }
  for (const [, c] of charges.changed) await db.suiteCharge.update({ where: { orgId_line_month_part: { orgId: c.orgId, line: c.line, month: c.month, part: c.part ?? 1 } }, data: chargeRow(c) });

  if (after.events.length) await db.suiteEvent.createMany({ data: after.events.map((e) => ({ ...e, at: new Date(e.at), nextAt: now })) });
}
