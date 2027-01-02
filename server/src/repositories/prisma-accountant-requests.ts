import { randomUUID } from 'node:crypto';
import { startAccess } from './prisma-receipt-email-senders.js';
import type { Prisma, PrismaClient } from '@prisma/client';
import { ACCOUNTANT_REQUEST_LIMIT_WINDOW_MS, ACCOUNTANT_REQUEST_RESEND_GAP_MS, requestRetryAfterSeconds } from '../accountants/requests.js';
import type { AccountantClientRequestRecord, AccountantGrantRecord, AccountantRequestRepository, UserLocale } from './ports.js';
import { UniqueViolation } from './memory.js';
import { accountantOfficeIdOf, auditRows, lockOrganization, toAccountantGrant, translate } from './prisma.js';

type Tx = Prisma.TransactionClient;

/** MUT-2001 (MUT-1425 R1, ADR-626): accountant client requests on Postgres. The limit rules live in accountants/requests.ts. */
export function prismaAccountantRequests(db: () => PrismaClient): AccountantRequestRepository {
  /** One accountant's sends run one at a time, so two parallel sends can't both pass the count. */
  const lockAccountant = (tx: Tx, accountantUserId: string) => tx.$queryRaw`SELECT id FROM users WHERE id = ${accountantUserId}::uuid FOR NO KEY UPDATE`;

  /** The accountant's rows the limits read: sent or resent in the window, or declined within the cool-off. */
  const limitRows = async (tx: Tx, accountantUserId: string, targetEmailDigest: string, at: Date, coolOffMs: number) =>
    (
      await tx.accountantClientRequest.findMany({
        where: {
          accountantUserId,
          OR: [
            { createdAt: { gt: new Date(at.getTime() - ACCOUNTANT_REQUEST_LIMIT_WINDOW_MS) } },
            { resentAt: { gt: new Date(at.getTime() - ACCOUNTANT_REQUEST_LIMIT_WINDOW_MS) } },
            { targetEmailDigest, status: 'DECLINED', respondedAt: { gt: new Date(at.getTime() - coolOffMs) } },
          ],
        },
      })
    ).map(toRequest);

  /** The live PENDING request addressed to the person, locked for the answer. */
  const lockedForTarget = async (tx: Tx, requestId: string, userId: string, email: string, at: Date) => {
    await tx.$queryRaw`SELECT id FROM accountant_client_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
    const row = await tx.accountantClientRequest.findFirst({
      where: { id: requestId, status: 'PENDING', expiresAt: { gt: at }, OR: [{ targetUserId: userId }, { targetUserId: null, targetEmail: email }] },
    });
    return row ? toRequest(row) : null;
  };

  return {
    create: (input) =>
      translate(() =>
        db().$transaction(async (tx) => {
          await lockAccountant(tx, input.accountantUserId);
          const open = await tx.accountantClientRequest.findFirst({ where: { accountantUserId: input.accountantUserId, targetEmailDigest: input.targetEmailDigest, status: 'PENDING', expiresAt: { gt: input.at } } });
          if (open) return { kind: 'open' as const, request: toRequest(open) };
          const rows = await limitRows(tx, input.accountantUserId, input.targetEmailDigest, input.at, input.limits.coolOffMs);
          const retryAfterSeconds = requestRetryAfterSeconds(rows, input);
          if (retryAfterSeconds > 0) return { kind: 'limited' as const, retryAfterSeconds };
          const request = toRequest(
            await tx.accountantClientRequest.create({
              data: {
                id: input.id,
                accountantUserId: input.accountantUserId,
                targetEmailDigest: input.targetEmailDigest,
                targetEmail: input.targetEmail,
                targetUserId: input.targetUserId,
                note: input.note,
                locale: input.locale,
                status: 'PENDING',
                createdAt: input.at,
                expiresAt: input.expiresAt,
              },
            }),
          );
          const audit = input.auditFor(request);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
          return { kind: 'created' as const, request };
        }),
      ),
    getForAccountant: async (accountantUserId, id) => {
      const row = await db().accountantClientRequest.findFirst({ where: { id, accountantUserId } });
      return row ? toRequest(row) : null;
    },
    listForAccountant: async ({ accountantUserId, since, cursor, limit }) =>
      (
        await db().accountantClientRequest.findMany({
          where: { accountantUserId, createdAt: { gte: since }, ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}) },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit,
        })
      ).map(toRequest),
    cancel: ({ accountantUserId, id, at, auditFor }) =>
      translate(() =>
        db().$transaction(async (tx) => {
          const { count } = await tx.accountantClientRequest.updateMany({ where: { id, accountantUserId, status: 'PENDING' }, data: { status: 'CANCELLED', respondedAt: at } });
          if (count === 0) return null;
          const request = toRequest(await tx.accountantClientRequest.findUniqueOrThrow({ where: { id } }));
          const audit = auditFor(request);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return request;
        }),
      ),
    resend: ({ accountantUserId, id, at, expiresAt, limits, auditFor }) =>
      translate(() =>
        db().$transaction(async (tx) => {
          await lockAccountant(tx, accountantUserId);
          const row = await tx.accountantClientRequest.findFirst({ where: { id, accountantUserId, status: 'PENDING' } });
          if (!row) return null;
          const gap = (row.resentAt ?? row.createdAt).getTime() + ACCOUNTANT_REQUEST_RESEND_GAP_MS - at.getTime();
          const rows = await limitRows(tx, accountantUserId, row.targetEmailDigest, at, limits.coolOffMs);
          const retryAfterSeconds = Math.max(gap > 0 ? Math.ceil(gap / 1000) : 0, requestRetryAfterSeconds(rows, { accountantUserId, targetEmailDigest: row.targetEmailDigest, at, limits }));
          if (retryAfterSeconds > 0) return { kind: 'limited' as const, retryAfterSeconds };
          const request = toRequest(await tx.accountantClientRequest.update({ where: { id }, data: { resentAt: at, expiresAt } }));
          const audit = auditFor(request);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return request;
        }),
      ),
    listPendingForTarget: async ({ userId, email, at }) => {
      // Binding first: an address's requests become the verified account's (the only write).
      await db().accountantClientRequest.updateMany({ where: { targetUserId: null, targetEmail: email, status: 'PENDING', expiresAt: { gt: at } }, data: { targetUserId: userId } });
      return (
        await db().accountantClientRequest.findMany({ where: { targetUserId: userId, status: 'PENDING', expiresAt: { gt: at } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
      ).map(toRequest);
    },
    accept: async (input) => {
      try {
        return await translate(() =>
          db().$transaction(async (tx) => {
            const request = await lockedForTarget(tx, input.requestId, input.userId, input.email, input.at);
            if (!request) return null;
            const accountantUserId = request.accountantUserId;
            // MUT-565: the accountant's accepts run one at a time (as grants.accept), then each profile under its lock.
            await lockAccountant(tx, accountantUserId);
            const plan: { organizationId: string; kind: 'already' | 'limit' | 'invite' | 'new'; inviteId?: string }[] = [];
            for (const organizationId of input.organizationIds) {
              await lockOrganization(tx, organizationId);
              if (await tx.accountantGrant.findFirst({ where: { organizationId, accountantUserId, status: 'ACTIVE' }, select: { id: true } })) {
                plan.push({ organizationId, kind: 'already' });
                continue;
              }
              const live = await tx.accountantGrant.findMany({
                where: { organizationId, OR: [{ status: 'ACTIVE' }, { status: 'PENDING', inviteExpiresAt: { gt: input.at } }] },
                select: { id: true, status: true, inviteEmail: true },
              });
              const invite = live.find((g) => g.status === 'PENDING' && g.inviteEmail === input.accountantEmail);
              if (invite) plan.push({ organizationId, kind: 'invite', inviteId: invite.id });
              else plan.push({ organizationId, kind: live.length >= input.maxPerProfile ? 'limit' : 'new' });
            }
            const adding = plan.filter((p) => p.kind === 'invite' || p.kind === 'new').length;
            if (input.maxActive !== undefined && input.maxActive !== null && adding > 0) {
              const active = await tx.accountantGrant.count({ where: { accountantUserId, status: 'ACTIVE' } });
              if (active + adding > input.maxActive) return { kind: 'cap_reached' as const, active };
            }
            const office = await accountantOfficeIdOf(tx, accountantUserId);
            const granted: AccountantGrantRecord[] = [];
            for (const p of plan) {
              if (p.kind === 'invite' || p.kind === 'new') await startAccess(tx, { organizationId: p.organizationId, userId: accountantUserId, at: input.at });
              if (p.kind === 'invite') {
                granted.push(
                  toAccountantGrant(
                    await tx.accountantGrant.update({ where: { id: p.inviteId! }, data: { status: 'ACTIVE', accountantUserId, acceptedAt: input.at, tokenDigest: null, officeOrganizationId: office } }),
                  ),
                );
              } else if (p.kind === 'new') {
                // MUT-2892: one whose time ran out still holds the address's one place (accountant_grants_one_live_invite).
                await tx.accountantGrant.updateMany({ where: { organizationId: p.organizationId, inviteEmail: { equals: input.accountantEmail, mode: 'insensitive' }, status: 'PENDING', inviteExpiresAt: { lte: input.at } }, data: { status: 'REVOKED', revokedAt: input.at, tokenDigest: null } });
                granted.push(
                  toAccountantGrant(
                    await tx.accountantGrant.create({
                      data: {
                        id: randomUUID(),
                        organizationId: p.organizationId,
                        inviteEmail: input.accountantEmail,
                        locale: request.locale,
                        invitedByUserId: input.userId,
                        accountantUserId,
                        officeOrganizationId: office,
                        status: 'ACTIVE',
                        inviteExpiresAt: input.at,
                        acceptedAt: input.at,
                        origin: 'ACCOUNTANT_REQUEST',
                        createdAt: input.at,
                      },
                    }),
                  ),
                );
              }
            }
            const answered = toRequest(await tx.accountantClientRequest.update({ where: { id: request.id }, data: { status: 'ACCEPTED', respondedAt: input.at, targetUserId: input.userId } }));
            const audit = input.auditFor(answered, granted);
            if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
            const skipped = plan.flatMap((p) => (p.kind === 'already' || p.kind === 'limit' ? [{ organizationId: p.organizationId, reason: p.kind }] : []));
            return { kind: 'accepted' as const, request: answered, granted, skipped };
          }),
        );
      } catch (err) {
        // The one-ACTIVE-per-profile index: a concurrent owner invite accept won; the request stays pending.
        if (err instanceof UniqueViolation) return null;
        throw err;
      }
    },
    decline: ({ requestId, userId, email, at, auditFor }) =>
      translate(() =>
        db().$transaction(async (tx) => {
          const request = await lockedForTarget(tx, requestId, userId, email, at);
          if (!request) return null;
          const declined = toRequest(await tx.accountantClientRequest.update({ where: { id: request.id }, data: { status: 'DECLINED', respondedAt: at, targetUserId: userId } }));
          const audit = auditFor(declined);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return declined;
        }),
      ),
    anonymiseForTarget: async ({ userId, email }) =>
      (await db().accountantClientRequest.updateMany({ where: { OR: [{ targetUserId: userId }, { targetEmail: email }] }, data: { targetEmail: null, note: null } })).count,
  };
}

function toRequest(row: Prisma.AccountantClientRequestGetPayload<object>): AccountantClientRequestRecord {
  return {
    id: row.id,
    accountantUserId: row.accountantUserId,
    targetEmailDigest: row.targetEmailDigest,
    targetEmail: row.targetEmail,
    targetUserId: row.targetUserId,
    note: row.note,
    locale: row.locale as UserLocale,
    status: row.status,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    respondedAt: row.respondedAt,
    resentAt: row.resentAt,
  };
}
