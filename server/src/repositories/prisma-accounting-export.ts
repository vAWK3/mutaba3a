import type { Prisma, PrismaClient } from '@prisma/client';
import type { MovementTypes } from '../accounting-export/card-map.js';
import { movementTypesOf, type AccountingExportRepository, type CardMapRecord, type CardMapWrite } from '../accounting-export/records.js';

/** MUT-1164: the accounting-export card maps on Postgres. A write (settings row, cards, version) is one transaction that holds the settings row. */
export function prismaAccountingExport(client: () => PrismaClient): AccountingExportRepository {
  async function read(db: Prisma.TransactionClient | PrismaClient, organizationId: string): Promise<CardMapRecord> {
    const [row, cards] = await Promise.all([db.accountingCardMap.findUnique({ where: { organizationId } }), db.accountingCard.findMany({ where: { organizationId } })]);
    return { templateOverride: row?.templateOverride ?? null, movementTypes: movementTypesOf(row?.movementTypes), version: row?.version ?? 0, cards: new Map(cards.map((c) => [c.accountKey, c.cardCode])) };
  }

  return {
    getCardMap: (organizationId) => read(client(), organizationId),

    putCardMap: (organizationId, write: CardMapWrite) =>
      client().$transaction(async (tx) => {
        // Holds the settings row (created empty at version 0 so there is a row to hold), so two writes never interleave.
        await tx.$executeRaw`INSERT INTO "accounting_card_maps" ("organizationId", "movementTypes", "version", "updatedAt") VALUES (${organizationId}::uuid, '{}'::jsonb, 0, ${write.now}) ON CONFLICT ("organizationId") DO NOTHING`;
        await tx.$queryRaw`SELECT "organizationId" FROM "accounting_card_maps" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        const current = await read(tx, organizationId);
        if ((write.expectedVersion ?? 0) !== current.version) return { ok: false as const, currentVersion: current.version };
        const changedKeys: string[] = [];
        for (const [key, code] of Object.entries(write.cards)) {
          const had = current.cards.get(key) ?? null;
          if (code === had) continue;
          changedKeys.push(key);
          if (code === null) await tx.accountingCard.delete({ where: { organizationId_accountKey: { organizationId, accountKey: key } } });
          else await tx.accountingCard.upsert({ where: { organizationId_accountKey: { organizationId, accountKey: key } }, create: { organizationId, accountKey: key, cardCode: code, updatedBy: write.updatedBy, updatedAt: write.now }, update: { cardCode: code, updatedBy: write.updatedBy, updatedAt: write.now } });
        }
        const movementTypes: MovementTypes = { ...current.movementTypes, ...write.movementTypes };
        const templateOverride = write.templateOverride === undefined ? current.templateOverride : write.templateOverride;
        const settingsChanged = templateOverride !== current.templateOverride || (Object.keys(movementTypes) as (keyof MovementTypes)[]).some((k) => movementTypes[k] !== current.movementTypes[k]);
        if (changedKeys.length === 0 && !settingsChanged) {
          // A first write that changes nothing leaves no row behind.
          if (current.version === 0) await tx.accountingCardMap.delete({ where: { organizationId } });
          return { ok: true as const, record: current, changedKeys, settingsChanged };
        }
        const version = current.version + 1;
        await tx.accountingCardMap.update({ where: { organizationId }, data: { templateOverride, movementTypes: movementTypes as Prisma.InputJsonObject, version, updatedAt: write.now } });
        return { ok: true as const, record: await read(tx, organizationId), changedKeys: changedKeys.sort(), settingsChanged };
      }),
  };
}
