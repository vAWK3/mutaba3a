import type { Prisma, PrismaClient, ReviewDecision, ReviewEvent, ReviewerProfile, ReviewItem, ReviewVersion, SupportMessage } from '@prisma/client';
import type {
  ApprovedReviewRow,
  LocalizedText,
  NewReviewEvent,
  ReviewDecisionRecord,
  ReviewerProfileRecord,
  ReviewerPublic,
  ReviewEventRecord,
  ReviewItemRecord,
  ReviewItemState,
  ReviewNoteRecord,
  ReviewOption,
  ReviewPlan,
  ReviewRefusal,
  ReviewRepository,
  ReviewStatus,
  ReviewTransactResult,
  ReviewVersionFile,
  ReviewVersionRecord,
} from '../reviews/records.js';

type Tx = Prisma.TransactionClient;
const json = (v: unknown) => v as Prisma.InputJsonValue;
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

const toItem = (r: ReviewItem): ReviewItemRecord => ({
  id: r.threadId,
  kind: r.kind as ReviewItemRecord['kind'],
  contentKind: r.contentKind as ReviewItemRecord['contentKind'],
  title: r.title as LocalizedText,
  contextUrl: r.contextUrl,
  ticketKey: r.ticketKey,
  options: r.options as unknown as ReviewOption[],
  status: r.status as ReviewStatus,
  reviewerUserId: r.reviewerUserId,
  createdVia: r.createdVia as ReviewItemRecord['createdVia'],
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  closedAt: r.closedAt,
});

const toVersion = (r: ReviewVersion): ReviewVersionRecord => ({
  id: r.id,
  itemId: r.itemId,
  n: r.n,
  body: r.body as LocalizedText,
  whatChanged: (r.whatChanged as LocalizedText | null) ?? null,
  files: r.files as unknown as ReviewVersionFile[],
  contentHash: r.contentHash,
  sentAt: r.sentAt,
  createdAt: r.createdAt,
});

const toDecision = (r: ReviewDecision, withdrawnAt: Date | null): ReviewDecisionRecord => ({
  id: r.id,
  itemId: r.itemId,
  versionId: r.versionId,
  outcome: r.outcome as ReviewDecisionRecord['outcome'],
  source: r.source as ReviewDecisionRecord['source'],
  optionKey: r.optionKey,
  text: r.text,
  reviewerUserId: r.reviewerUserId,
  reviewerPublic: (r.reviewerPublic as unknown as ReviewerPublic | null) ?? null,
  recordedByUserId: r.recordedByUserId,
  saidOn: isoDay(r.saidOn),
  createdAt: r.createdAt,
  withdrawnAt,
});

const toEvent = (r: ReviewEvent): ReviewEventRecord => ({
  id: r.id,
  itemId: r.itemId,
  action: r.action as ReviewEventRecord['action'],
  actorKind: r.actorKind as ReviewEventRecord['actorKind'],
  actorId: r.actorId,
  metadata: (r.metadata as Record<string, unknown> | null) ?? null,
  createdAt: r.createdAt,
});

const toNote = (r: SupportMessage): ReviewNoteRecord => ({
  id: r.id,
  itemId: r.threadId,
  authorKind: r.authorKind === 'staff' ? 'operator' : 'reviewer',
  authorUserId: r.authorUserId,
  authorName: r.authorName,
  body: r.body,
  createdAt: r.createdAt,
});

const toProfile = (r: ReviewerProfile): ReviewerProfileRecord => ({ userId: r.userId, names: r.names as LocalizedText, titles: r.titles as LocalizedText, nameShownConsentedAt: r.nameShownConsentedAt, updatedAt: r.updatedAt });

const eventData = (e: NewReviewEvent): Prisma.ReviewEventCreateManyInput => ({
  id: e.id,
  itemId: e.itemId ?? null,
  action: e.action,
  actorKind: e.actorKind,
  actorId: e.actorId,
  ...(e.metadata ? { metadata: json(e.metadata) } : {}),
  createdAt: e.createdAt,
});

const versionData = (v: ReviewVersionRecord): Prisma.ReviewVersionCreateManyInput => ({
  id: v.id,
  itemId: v.itemId,
  n: v.n,
  body: json(v.body),
  ...(v.whatChanged ? { whatChanged: json(v.whatChanged) } : {}),
  files: json(v.files),
  contentHash: v.contentHash,
  sentAt: v.sentAt,
  createdAt: v.createdAt,
});

async function withdrawalsOf(tx: Tx, itemIds: readonly string[]): Promise<Map<string, Date>> {
  if (itemIds.length === 0) return new Map();
  const rows = await tx.reviewEvent.findMany({ where: { itemId: { in: [...itemIds] }, action: 'decision_withdrawn' }, select: { metadata: true, createdAt: true } });
  return new Map(rows.map((r) => [String((r.metadata as Record<string, unknown> | null)?.['decisionId']), r.createdAt]));
}

async function stateOf(tx: Tx, id: string): Promise<ReviewItemState | null> {
  const item = await tx.reviewItem.findUnique({ where: { threadId: id } });
  if (!item) return null;
  const [versions, decisions, notes, withdrawn] = await Promise.all([
    tx.reviewVersion.findMany({ where: { itemId: id }, orderBy: { n: 'asc' } }),
    tx.reviewDecision.findMany({ where: { itemId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    tx.supportMessage.findMany({ where: { threadId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    withdrawalsOf(tx, [id]),
  ]);
  return { item: toItem(item), versions: versions.map(toVersion), decisions: decisions.map((d) => toDecision(d, withdrawn.get(d.id) ?? null)), notes: notes.map(toNote) };
}

async function applyPlan(tx: Tx, itemId: string, plan: ReviewPlan): Promise<void> {
  if (plan.version) await tx.reviewVersion.create({ data: versionData(plan.version) });
  if (plan.sendVersionId) {
    const sent = await tx.reviewVersion.updateMany({ where: { id: plan.sendVersionId.id, itemId, sentAt: null }, data: { sentAt: plan.sendVersionId.at } });
    if (sent.count !== 1) throw new Error('a sent review version is immutable (MUT-2257)');
  }
  if (plan.decision) {
    const d = plan.decision;
    await tx.reviewDecision.create({
      data: {
        id: d.id,
        itemId: d.itemId,
        versionId: d.versionId,
        outcome: d.outcome,
        source: d.source,
        optionKey: d.optionKey,
        text: d.text,
        reviewerUserId: d.reviewerUserId,
        ...(d.reviewerPublic ? { reviewerPublic: json(d.reviewerPublic) } : {}),
        recordedByUserId: d.recordedByUserId,
        saidOn: d.saidOn ? new Date(`${d.saidOn}T00:00:00.000Z`) : null,
        createdAt: d.createdAt,
      },
    });
  }
  if (plan.note) {
    const n = plan.note;
    await tx.supportMessage.create({ data: { id: n.id, threadId: itemId, authorKind: n.authorKind === 'operator' ? 'staff' : 'accountant', authorUserId: n.authorUserId, authorName: n.authorName, kind: 'message', body: n.body, createdAt: n.createdAt } });
    await tx.supportThread.update({ where: { id: itemId }, data: { lastMessageAt: n.createdAt, updatedAt: n.createdAt } });
  }
  await tx.reviewItem.update({ where: { threadId: itemId }, data: { status: plan.status, updatedAt: plan.updatedAt, ...(plan.closedAt !== undefined ? { closedAt: plan.closedAt } : {}) } });
  if (plan.closedAt !== undefined) await tx.supportThread.update({ where: { id: itemId }, data: { status: plan.closedAt ? 'closed' : 'open', closedAt: plan.closedAt, updatedAt: plan.updatedAt } });
  if (plan.events.length > 0) await tx.reviewEvent.createMany({ data: plan.events.map((e) => eventData({ ...e, itemId: e.itemId ?? itemId })) });
}

/**
 * MUT-2257 (ADR-661): the review desk on Postgres. A rule runs inside an interactive transaction after the item's row is
 * locked (SELECT ... FOR UPDATE), so two decisions on one item are serialised and the second sees the first. Decisions and
 * events are append-only (database triggers); a sent version is frozen (trigger).
 */
export function prismaReviews(db: () => PrismaClient): ReviewRepository {
  return {
    createItem: async ({ item, version, events, locale }) =>
      db().$transaction(async (tx) => {
        await tx.supportThread.create({
          data: { id: item.id, kind: 'review', locale, category: 'other', priority: 'P3', status: 'open', channel: 'web', lastMessageAt: item.createdAt, createdAt: item.createdAt, updatedAt: item.createdAt },
        });
        await tx.reviewItem.create({
          data: {
            threadId: item.id,
            kind: item.kind,
            contentKind: item.contentKind,
            title: json(item.title),
            contextUrl: item.contextUrl,
            ticketKey: item.ticketKey,
            options: json(item.options),
            status: item.status,
            reviewerUserId: item.reviewerUserId,
            createdVia: item.createdVia,
            createdAt: item.createdAt,
            updatedAt: item.updatedAt,
            closedAt: item.closedAt,
          },
        });
        await tx.reviewVersion.create({ data: versionData(version) });
        if (events.length > 0) await tx.reviewEvent.createMany({ data: events.map(eventData) });
        return (await stateOf(tx, item.id))!;
      }),

    getItem: async (id) => db().$transaction((tx) => stateOf(tx, id)),

    listItems: async (filter) => {
      const after = filter.after ?? null;
      const rows = await db().reviewItem.findMany({
        where: {
          ...(filter.reviewerUserId !== undefined ? { reviewerUserId: filter.reviewerUserId } : {}),
          ...(filter.statuses ? { status: { in: [...filter.statuses] } } : {}),
          ...(filter.ticketKey !== undefined ? { ticketKey: filter.ticketKey } : {}),
          ...(after ? { OR: [{ updatedAt: { lt: after.updatedAt } }, { updatedAt: after.updatedAt, threadId: { lt: after.id } }] } : {}),
        },
        orderBy: [{ updatedAt: 'desc' }, { threadId: 'desc' }],
        take: filter.limit,
      });
      return rows.map(toItem);
    },

    countByStatus: async (reviewerUserId) => {
      const rows = await db().reviewItem.groupBy({ by: ['status'], where: { reviewerUserId }, _count: { _all: true } });
      return Object.fromEntries(rows.map((r) => [r.status, r._count._all])) as Partial<Record<ReviewStatus, number>>;
    },

    transact: async <T>(itemId: string, rule: (state: ReviewItemState) => { plan: ReviewPlan; value: T } | ReviewRefusal): Promise<ReviewTransactResult<T>> =>
      db().$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "threadId"::text AS id FROM "review_items" WHERE "threadId" = ${itemId}::uuid FOR UPDATE`;
        if (locked.length === 0) return { kind: 'missing' } as const;
        const state = (await stateOf(tx, itemId))!;
        const out = rule(state);
        if ('refused' in out) return { kind: 'refused', refusal: out } as const;
        await applyPlan(tx, itemId, out.plan);
        return { kind: 'done', state: (await stateOf(tx, itemId))!, value: out.value } as const;
      }),

    appendEvents: async (events) => {
      if (events.length > 0) await db().reviewEvent.createMany({ data: events.map(eventData) });
    },

    eventsOf: async (itemId) => (await db().reviewEvent.findMany({ where: { itemId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toEvent),

    approvedSince: async ({ since, limit }) =>
      db().$transaction(async (tx) => {
        const rows = await tx.reviewDecision.findMany({ where: { outcome: 'approved', createdAt: { gte: since } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { item: true, version: true } });
        const withdrawn = await withdrawalsOf(tx, [...new Set(rows.map((r) => r.itemId))]);
        const out: ApprovedReviewRow[] = [];
        for (const r of rows) {
          if (withdrawn.has(r.id)) continue;
          out.push({ item: toItem(r.item), version: toVersion(r.version), decision: toDecision(r, null) });
          if (out.length >= limit) break;
        }
        return out;
      }),

    reviewerAt: async (userId) => (await db().user.findUnique({ where: { id: userId }, select: { reviewerAt: true } }))?.reviewerAt ?? null,

    listReviewers: async () => (await db().user.findMany({ where: { reviewerAt: { not: null } }, select: { id: true, reviewerAt: true }, orderBy: [{ reviewerAt: 'asc' }, { id: 'asc' }] })).map((u) => ({ userId: u.id, reviewerAt: u.reviewerAt! })),

    setReviewer: async ({ userId, at, event }) =>
      db().$transaction(async (tx) => {
        // A second grant keeps the first time. A raw Date binds as timestamptz: store it as UTC, whatever the session's TimeZone.
        const changed = at ? await tx.$executeRaw`UPDATE "users" SET "reviewerAt" = COALESCE("reviewerAt", (${at}::timestamptz AT TIME ZONE 'UTC')) WHERE id = ${userId}::uuid` : (await tx.user.updateMany({ where: { id: userId }, data: { reviewerAt: null } })).count;
        if (changed === 0) return false;
        await tx.reviewEvent.create({ data: eventData(event) });
        return true;
      }),

    getProfile: async (userId) => {
      const row = await db().reviewerProfile.findUnique({ where: { userId } });
      return row ? toProfile(row) : null;
    },

    putProfile: async ({ profile, event }) =>
      db().$transaction(async (tx) => {
        const data = { names: json(profile.names), titles: json(profile.titles), nameShownConsentedAt: profile.nameShownConsentedAt, updatedAt: profile.updatedAt };
        const row = await tx.reviewerProfile.upsert({ where: { userId: profile.userId }, create: { userId: profile.userId, ...data }, update: data });
        await tx.reviewEvent.create({ data: eventData(event) });
        return toProfile(row);
      }),

    markSeen: async ({ itemId, userId, at }) => {
      await db().$executeRaw`
        INSERT INTO "support_thread_reads" ("threadId", "userId", "seenAt") VALUES (${itemId}::uuid, ${userId}::uuid, (${at}::timestamptz AT TIME ZONE 'UTC'))
        ON CONFLICT ("threadId", "userId") DO UPDATE SET "seenAt" = GREATEST("support_thread_reads"."seenAt", EXCLUDED."seenAt")`;
    },

    seenAt: async (userId, itemIds) => {
      if (itemIds.length === 0) return new Map();
      const rows = await db().supportThreadRead.findMany({ where: { userId, threadId: { in: [...itemIds] } } });
      return new Map(rows.map((r) => [r.threadId, r.seenAt]));
    },

    lastNotice: async (reviewerUserId) => {
      const row = await db().reviewEvent.findFirst({ where: { action: 'notice_sent', itemId: null, metadata: { path: ['reviewerUserId'], equals: reviewerUserId } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      return row ? toEvent(row) : null;
    },
  };
}
