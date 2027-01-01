import { Prisma, type PrismaClient, type ReceiptEmailSender } from '@prisma/client';
import type { SenderDisabledReason, SenderStatus } from '../receipt-email/senders.js';
import type { AddReceiptEmailSenderResult, ReceiptEmailSenderRecord, ReceiptEmailSenderRepository, UserLocale, VerifyReceiptEmailSenderResult } from './ports.js';
import { translate } from './prisma.js';

/**
 * MUT-1072 (epic MUT-1067): receipts-by-email senders on Postgres. The two partial unique indexes (migration
 * 20261203110000) are the last word on "one VERIFIED row per key" and "one live row per account and key": a write that
 * loses a race to them answers `taken` (or `exists`), never an error.
 */

type Tx = Prisma.TransactionClient;

/** MUT-2781: the person's addresses for this profile wait, paused, for them to choose it again. Runs in the removal's transaction. */
export async function pauseRemovedSenders(db: Pick<Tx, 'receiptEmailSender'>, { organizationId, userId, at }: { organizationId: string; userId: string; at: Date }): Promise<void> {
  await db.receiptEmailSender.updateMany({ where: { organizationId, userId }, data: { status: 'DISABLED', disabledReason: 'REMOVED', updatedAt: at } });
}

/**
 * MUT-2781 (ADR-835): run in the transaction that gives a person access to a profile, before it does. Without access now,
 * they start as anyone new would: an address still here from before is paused and a default still naming it is cleared, so
 * nothing comes back by itself. Someone who has access (an accountant becoming a co-owner) keeps both.
 */
export async function startAccess(tx: Tx, { organizationId, userId, at }: { organizationId: string; userId: string; at: Date }): Promise<void> {
  if (await tx.membership.count({ where: { organizationId, userId } })) return;
  if (await tx.accountantGrant.count({ where: { organizationId, accountantUserId: userId, status: 'ACTIVE' } })) return;
  await pauseRemovedSenders(tx, { organizationId, userId, at });
  await tx.user.updateMany({ where: { id: userId, defaultProfileId: organizationId }, data: { defaultProfileId: null } });
}

export function toReceiptEmailSender(row: ReceiptEmailSender): ReceiptEmailSenderRecord {
  return {
    id: row.id,
    userId: row.userId,
    organizationId: row.organizationId,
    email: row.email,
    emailKey: row.emailKey,
    status: row.status as SenderStatus,
    disabledReason: row.disabledReason as SenderDisabledReason | null,
    tokenDigest: row.tokenDigest,
    tokenExpiresAt: row.tokenExpiresAt,
    verifiedAt: row.verifiedAt,
    isAccountEmail: row.isAccountEmail,
    locale: row.locale as UserLocale,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const ORDER = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/** One add at a time per account, so two racing adds can't both pass the live-sender limit. */
async function lockAccount(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`receipt_email_senders:${userId}`}))`;
}

const verifiedHolder = (tx: Tx | PrismaClient, emailKey: string, exceptId: string | null) =>
  tx.receiptEmailSender.findFirst({ where: { emailKey, status: 'VERIFIED', ...(exceptId ? { NOT: { id: exceptId } } : {}) } });

export function prismaReceiptEmailSenders(client: () => PrismaClient): ReceiptEmailSenderRepository {
  return {
    introSeenOf: async (userId) => (await client().user.findUnique({ where: { id: userId }, select: { receiptEmailIntroSeenAt: true } }))?.receiptEmailIntroSeenAt ?? null,
    markIntroSeen: async (userId, at) => {
      // Conditional: two devices dismissing at once keep the first instant.
      await client().user.updateMany({ where: { id: userId, receiptEmailIntroSeenAt: null }, data: { receiptEmailIntroSeenAt: at } });
      return (await client().user.findUnique({ where: { id: userId }, select: { receiptEmailIntroSeenAt: true } }))?.receiptEmailIntroSeenAt ?? null;
    },

    enabledOf: async (userId) => (await client().user.findUnique({ where: { id: userId }, select: { receiptEmailOffAt: true } }))?.receiptEmailOffAt == null,
    setEnabled: async (userId, enabled, at) => {
      // Conditional, so a repeat keeps the first instant and two devices never disagree.
      if (enabled) await client().user.updateMany({ where: { id: userId, receiptEmailOffAt: { not: null } }, data: { receiptEmailOffAt: null } });
      else await client().user.updateMany({ where: { id: userId, receiptEmailOffAt: null }, data: { receiptEmailOffAt: at } });
      return (await client().user.findUnique({ where: { id: userId }, select: { receiptEmailOffAt: true } }))?.receiptEmailOffAt == null;
    },
    markFirstEmailApproved: async (userId, at) => (await client().user.updateMany({ where: { id: userId, firstEmailReceiptApprovedAt: null }, data: { firstEmailReceiptApprovedAt: at } })).count === 1,

    listForUser: async (userId) => (await client().receiptEmailSender.findMany({ where: { userId }, orderBy: ORDER })).map(toReceiptEmailSender),

    listOthersForOrganizations: async (userId, organizationIds) => {
      if (organizationIds.length === 0) return [];
      const rows = await client().receiptEmailSender.findMany({ where: { organizationId: { in: [...organizationIds] }, NOT: [{ userId }, { status: 'DISABLED' }] }, orderBy: ORDER });
      return rows.map(toReceiptEmailSender);
    },

    getById: async (id) => {
      const row = await client().receiptEmailSender.findUnique({ where: { id } });
      return row ? toReceiptEmailSender(row) : null;
    },

    findByTokenDigest: async (tokenDigest) => {
      const row = await client().receiptEmailSender.findUnique({ where: { tokenDigest } });
      return row ? toReceiptEmailSender(row) : null;
    },

    findVerifiedByKey: async (emailKey) => {
      const row = await verifiedHolder(client(), emailKey, null);
      return row ? toReceiptEmailSender(row) : null;
    },

    add: async (input): Promise<AddReceiptEmailSenderResult> => {
      try {
        return await translate(() =>
          client().$transaction(async (tx) => {
            await lockAccount(tx, input.userId);
            const own = await tx.receiptEmailSender.findFirst({ where: { userId: input.userId, emailKey: input.emailKey, NOT: { status: 'DISABLED' } } });
            if (own) return { kind: 'exists' as const, sender: toReceiptEmailSender(own) };
            if (await verifiedHolder(tx, input.emailKey, null)) return { kind: 'taken' as const };
            const count = await tx.receiptEmailSender.count({ where: { userId: input.userId, NOT: { status: 'DISABLED' } } });
            if (count >= input.max) return { kind: 'limit' as const, count };
            const row = await tx.receiptEmailSender.create({
              data: {
                userId: input.userId,
                organizationId: input.organizationId,
                email: input.email,
                emailKey: input.emailKey,
                status: input.verified ? 'VERIFIED' : 'PENDING',
                tokenDigest: input.tokenDigest,
                tokenExpiresAt: input.tokenExpiresAt,
                verifiedAt: input.verified ? input.at : null,
                isAccountEmail: input.isAccountEmail,
                locale: input.locale,
                createdAt: input.at,
                updatedAt: input.at,
              },
            });
            return { kind: 'created' as const, sender: toReceiptEmailSender(row) };
          }),
        );
      } catch (err) {
        // Another account verified the key between the read and the insert (one_verified_key), or this account's own
        // concurrent add won (one_live_per_account, which the lock already rules out).
        if (isUniqueViolation(err) || (err instanceof Error && err.name === 'UniqueViolation')) return { kind: 'taken' };
        throw err;
      }
    },

    reissue: async ({ id, tokenDigest, tokenExpiresAt, at }) => {
      const updated = await client().receiptEmailSender.updateMany({ where: { id, status: 'PENDING' }, data: { tokenDigest, tokenExpiresAt, updatedAt: at } });
      if (updated.count === 0) return null;
      const row = await client().receiptEmailSender.findUnique({ where: { id } });
      return row ? toReceiptEmailSender(row) : null;
    },

    verify: async ({ tokenDigest, at }): Promise<VerifyReceiptEmailSenderResult> => {
      try {
        return await client().$transaction(async (tx) => {
          // The row lock makes the token single use: a second confirm waits, then finds it VERIFIED (`already`).
          const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "receipt_email_senders" WHERE "tokenDigest" = ${tokenDigest} FOR UPDATE`;
          const id = locked[0]?.id;
          const row = id ? await tx.receiptEmailSender.findUnique({ where: { id } }) : null;
          if (row?.status === 'VERIFIED') return { kind: 'already' as const, sender: toReceiptEmailSender(row) };
          if (!row || row.status !== 'PENDING') return { kind: 'not_found' as const };
          if (row.tokenExpiresAt === null || row.tokenExpiresAt <= at) return { kind: 'expired' as const, sender: toReceiptEmailSender(row) };
          if (await verifiedHolder(tx, row.emailKey, row.id)) return { kind: 'taken' as const, sender: toReceiptEmailSender(row) };
          const verified = await tx.receiptEmailSender.update({ where: { id: row.id }, data: { status: 'VERIFIED', verifiedAt: at, updatedAt: at } });
          return { kind: 'verified' as const, sender: toReceiptEmailSender(verified) };
        });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        // Another account's confirm of the same key committed first.
        const row = await client().receiptEmailSender.findUnique({ where: { tokenDigest } });
        return row ? { kind: 'taken', sender: toReceiptEmailSender(row) } : { kind: 'not_found' };
      }
    },

    setProfile: async ({ id, organizationId, at }) => {
      try {
        return await translate(() =>
          client().$transaction(async (tx) => {
            const row = await tx.receiptEmailSender.findUnique({ where: { id } });
            if (!row) return null;
            const back = row.status === 'DISABLED' ? (row.verifiedAt !== null ? 'VERIFIED' : 'PENDING') : row.status;
            if (row.status === 'DISABLED' && back === 'VERIFIED' && (await verifiedHolder(tx, row.emailKey, row.id))) return 'taken' as const;
            const updated = await tx.receiptEmailSender.update({ where: { id }, data: { organizationId, status: back, disabledReason: null, updatedAt: at } });
            return toReceiptEmailSender(updated);
          }),
        );
      } catch (err) {
        if (isUniqueViolation(err) || (err instanceof Error && err.name === 'UniqueViolation')) return 'taken';
        throw err;
      }
    },

    disable: async ({ id, reason, at }) => {
      const updated = await client().receiptEmailSender.updateMany({ where: { id, NOT: { status: 'DISABLED' } }, data: { status: 'DISABLED', disabledReason: reason, updatedAt: at } });
      if (updated.count === 0) return null;
      const row = await client().receiptEmailSender.findUnique({ where: { id } });
      return row ? toReceiptEmailSender(row) : null;
    },

    restore: async ({ id, at }) => {
      try {
        const updated = await client().receiptEmailSender.updateMany({
          where: { id, status: 'DISABLED', NOT: [{ disabledReason: null }, { disabledReason: 'REMOVED' }, { verifiedAt: null }] },
          data: { status: 'VERIFIED', disabledReason: null, updatedAt: at },
        });
        if (updated.count === 0) return null;
      } catch (err) {
        if (isUniqueViolation(err)) return 'taken';
        throw err;
      }
      const row = await client().receiptEmailSender.findUnique({ where: { id } });
      return row ? toReceiptEmailSender(row) : null;
    },

    remove: async (id) => (await client().receiptEmailSender.deleteMany({ where: { id } })).count > 0,
  };
}
