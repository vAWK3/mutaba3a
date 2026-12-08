import { randomUUID } from 'node:crypto';
import { Prisma, type InvoiceCopyAddress as AddressRow, type InvoiceCopyEmail as EmailRow, type PrismaClient } from '@prisma/client';
import { hardCapOf } from '../usage/caps.js';
import { UsageCapReached } from '../usage/cap-reached.js';
import { usageEvent } from '../usage/event.js';
import { incomeInvoiceUsageKey } from './memory-income-invoices.js';
import { toIncomeInvoice } from './prisma-income-invoices.js';
import { recordUsageManyTx } from './prisma-usage.js';
import type { FileInvoiceCopyInput, InvoiceCopyAddressRecord, InvoiceCopyAddressStatus, InvoiceCopyEmailOutcome, InvoiceCopyEmailRecord, InvoiceCopyFile, InvoiceCopyRepository } from './ports.js';

/**
 * MUT-1297 (epic MUT-1294, ADR-458): invoice copies by email on Postgres. One live address per profile is the partial
 * unique index `invoice_copy_addresses_one_live`; one filing row per message per address is
 * `invoice_copy_emails_one_message_per_address`. `file` inserts the items, counts their scans under the cap and moves
 * the row in one transaction (UsageCapReached rolls it all back).
 */

type Tx = Prisma.TransactionClient;
const HOLDING: InvoiceCopyEmailOutcome[] = ['RECEIVED', 'OVER_CAP'];

const toAddress = (row: AddressRow): InvoiceCopyAddressRecord => ({ ...row, status: row.status as InvoiceCopyAddressStatus });
const toEmail = (row: EmailRow): InvoiceCopyEmailRecord => ({ ...row, outcome: row.outcome as InvoiceCopyEmailOutcome });

const isUniqueViolation = (err: unknown): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

function itemData(input: Pick<FileInvoiceCopyInput, 'emailId' | 'organizationId' | 'uploadedByUserId'>, file: InvoiceCopyFile, at: Date) {
  const { generation, ...rest } = file;
  return { ...rest, organizationId: input.organizationId, source: 'EMAIL', status: 'TO_REVIEW', uploadedByUserId: input.uploadedByUserId, createdAt: at, objectGeneration: generation, copyEmailId: input.emailId };
}

/** The row, locked, when it is in `from`; else what it is (or null). */
async function openRow(tx: Tx, input: Pick<FileInvoiceCopyInput, 'emailId' | 'organizationId' | 'from'>): Promise<{ open: boolean; row: EmailRow | null }> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "invoice_copy_emails" WHERE "id" = ${input.emailId}::uuid AND "organizationId" = ${input.organizationId}::uuid FOR UPDATE`;
  const row = locked.length ? await tx.invoiceCopyEmail.findUnique({ where: { id: input.emailId } }) : null;
  return { open: row !== null && (input.from as readonly string[]).includes(row.outcome), row };
}

export function prismaInvoiceCopies(client: () => PrismaClient): InvoiceCopyRepository {
  const db = () => client();
  const live = (organizationId: string, tx: Tx | PrismaClient = db()) => tx.invoiceCopyAddress.findFirst({ where: { organizationId, status: { not: 'REPLACED' } } });

  return {
    liveAddress: async (organizationId) => {
      const row = await live(organizationId);
      return row ? toAddress(row) : null;
    },

    ensureAddress: async (organizationId, ownerUserId, localPart, at) => {
      const found = await live(organizationId);
      if (found) return { address: toAddress(found), created: false };
      try {
        const row = await db().invoiceCopyAddress.create({ data: { id: randomUUID(), organizationId, localPart, status: 'ON', ownerUserId, createdAt: at, updatedAt: at } });
        return { address: toAddress(row), created: true };
      } catch (err) {
        // Two tabs at once: the one-live index lets one in; the other answers the winner's row.
        if (!isUniqueViolation(err)) throw err;
        const winner = await live(organizationId);
        if (!winner) throw err;
        return { address: toAddress(winner), created: false };
      }
    },

    setEnabled: async (organizationId, enabled, actorUserId, at) => {
      const status = enabled ? 'ON' : 'OFF';
      const { count } = await db().invoiceCopyAddress.updateMany({
        where: { organizationId, status: enabled ? 'OFF' : 'ON' },
        data: { status, updatedAt: at, ...(enabled ? { ownerUserId: actorUserId } : {}) },
      });
      const row = await live(organizationId);
      return row ? { address: toAddress(row), changed: count === 1 } : null;
    },

    replace: (organizationId, newLocalPart, actorUserId, at) =>
      db().$transaction(async (tx) => {
        const current = await live(organizationId, tx);
        if (!current) return null;
        const { count } = await tx.invoiceCopyAddress.updateMany({ where: { id: current.id, status: current.status }, data: { status: 'REPLACED', replacedAt: at, updatedAt: at } });
        if (count !== 1) return null;
        const to = await tx.invoiceCopyAddress.create({ data: { id: randomUUID(), organizationId, localPart: newLocalPart, status: 'ON', ownerUserId: actorUserId, createdAt: at, updatedAt: at } });
        const from = await tx.invoiceCopyAddress.findUniqueOrThrow({ where: { id: current.id } });
        return { from: toAddress(from), to: toAddress(to) };
      }),

    replacedSince: (organizationId, since) => db().invoiceCopyAddress.count({ where: { organizationId, status: 'REPLACED', replacedAt: { gte: since } } }),

    addressByLocalPart: async (localPart) => {
      const row = await db().invoiceCopyAddress.findUnique({ where: { localPart } });
      return row ? toAddress(row) : null;
    },

    startEmail: async (input, at) => {
      const dedupeKey = input.dedupe ? input.messageIdHash : null;
      const data = {
        id: input.id,
        organizationId: input.organizationId,
        addressId: input.addressId,
        messageIdHash: input.messageIdHash,
        dedupeKey,
        subjectKey: input.subjectKey,
        outcome: input.outcome,
        subject: input.subject,
        ignoredCount: input.ignoredCount,
        rawStorageKey: input.rawStorageKey,
        receivedAt: input.receivedAt,
        createdAt: at,
        updatedAt: at,
      };
      try {
        return { kind: 'started', email: toEmail(await db().invoiceCopyEmail.create({ data })) };
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        const held =
          (dedupeKey ? await db().invoiceCopyEmail.findFirst({ where: { addressId: input.addressId, dedupeKey } }) : null) ?? (await db().invoiceCopyEmail.findUnique({ where: { id: input.id } }));
        if (!held) throw err;
        return { kind: 'exists', email: toEmail(held) };
      }
    },

    getEmail: async (id) => {
      const row = await db().invoiceCopyEmail.findUnique({ where: { id } });
      return row ? toEmail(row) : null;
    },

    file: async (input, at) => {
      try {
        return await db().$transaction(async (tx) => {
          const { open, row } = await openRow(tx, input);
          if (!open) return { kind: 'not_open' as const, email: row ? toEmail(row) : null };
          const data = input.files.map((f) => ({ ...itemData(input, f, at), readStatus: 'PENDING', readRequestedAt: at }));
          await tx.incomeInvoice.createMany({ data });
          if (input.usage && data.length > 0) {
            const usage = input.usage;
            const events = data.map((d) => usageEvent(usage, { kind: 'SCAN', detail: 'INVOICE', entityKey: incomeInvoiceUsageKey(d.id), organizationId: input.organizationId }, at));
            // At the cap UsageCapReached rolls the items and the row back with it.
            await recordUsageManyTx(tx, events, hardCapOf(usage.plan, 'SCANS', usage.caps, usage.limits));
          }
          const email = await tx.invoiceCopyEmail.update({ where: { id: input.emailId }, data: { outcome: 'FILED', itemCount: data.length, heldUntil: null, updatedAt: at } });
          const items = await tx.incomeInvoice.findMany({ where: { id: { in: data.map((d) => d.id) } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
          const order = new Map(data.map((d, i) => [d.id, i]));
          return { kind: 'filed' as const, email: toEmail(email), items: items.sort((a, b) => order.get(a.id)! - order.get(b.id)!).map(toIncomeInvoice) };
        });
      } catch (err) {
        if (err instanceof UsageCapReached) return { kind: 'plan_limit', used: err.used, cap: err.cap };
        throw err;
      }
    },

    fileUnread: (input, at) =>
      db().$transaction(async (tx) => {
        const { open, row } = await openRow(tx, input);
        if (!open) return { kind: 'not_open' as const, email: row ? toEmail(row) : null };
        const item = await tx.incomeInvoice.create({ data: { ...itemData(input, input.file, at), readStatus: 'FAILED', readFailReason: 'no_attachment' } });
        const email = await tx.invoiceCopyEmail.update({ where: { id: input.emailId }, data: { outcome: 'NO_ATTACHMENT', itemCount: 1, updatedAt: at } });
        return { kind: 'filed' as const, email: toEmail(email), items: [toIncomeInvoice(item)] };
      }),

    settle: async (id, input, at) => {
      const { count } = await db().invoiceCopyEmail.updateMany({
        where: { id, outcome: { in: [...input.from] } },
        data: {
          outcome: input.outcome,
          updatedAt: at,
          ...(input.rawStorageKey !== undefined ? { rawStorageKey: input.rawStorageKey } : {}),
          ...(input.heldUntil !== undefined ? { heldUntil: input.heldUntil } : {}),
        },
      });
      return count === 1;
    },

    recent: async (organizationId, since, limit) => {
      const rows = await db().invoiceCopyEmail.findMany({
        where: { organizationId, receivedAt: { gte: since } },
        orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
        take: limit,
        include: { items: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
      });
      return rows.map(({ items, ...email }) => ({ email: toEmail(email), items: items.map(toIncomeInvoice) }));
    },

    countSince: (addressId, since) => db().invoiceCopyEmail.count({ where: { addressId, receivedAt: { gte: since } } }),

    listHeld: async (scope, now, limit) =>
      (
        await db().invoiceCopyEmail.findMany({
          where: { outcome: 'OVER_CAP', OR: [{ heldUntil: null }, { heldUntil: { gt: now } }], ...(scope.subjectKey ? { subjectKey: scope.subjectKey } : {}) },
          orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toEmail),

    listHeldExpired: async (now, limit) =>
      (await db().invoiceCopyEmail.findMany({ where: { outcome: 'OVER_CAP', heldUntil: { lte: now } }, orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }], take: limit })).map(toEmail),

    listStuck: async (before, limit) =>
      (await db().invoiceCopyEmail.findMany({ where: { outcome: 'RECEIVED', receivedAt: { lt: before } }, orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }], take: limit })).map(toEmail),

    // The items' `copyEmailId` is SET NULL by the foreign key.
    deleteRowsBefore: async (before) => (await db().invoiceCopyEmail.deleteMany({ where: { receivedAt: { lt: before }, outcome: { notIn: HOLDING } } })).count,
  };
}
