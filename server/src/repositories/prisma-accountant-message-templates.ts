import type { PrismaClient } from '@prisma/client';
import type { AccountantMessageBodies, AccountantMessageLocale, AccountantMessageTemplateRecord, AccountantMessageTemplateRepository } from './ports.js';
import { translate } from './prisma.js';

/**
 * MUT-980 (epic MUT-977): accountant message templates on Postgres. An edit writes the next version's rows in one
 * transaction after a conditional bump of `currentVersion` (the optimistic lock): two edits of the same version can't both win.
 */

interface TemplateRow {
  id: string;
  accountantUserId: string;
  name: string;
  currentVersion: number;
  copiedFromStarter: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const toBodies = (rows: { locale: string; body: string }[]): AccountantMessageBodies =>
  Object.fromEntries(rows.map((r) => [r.locale as AccountantMessageLocale, r.body])) as AccountantMessageBodies;

const toRecord = (row: TemplateRow, version: number, bodies: AccountantMessageBodies): AccountantMessageTemplateRecord => ({
  id: row.id,
  accountantUserId: row.accountantUserId,
  name: row.name,
  currentVersion: row.currentVersion,
  version,
  bodies,
  copiedFromStarter: row.copiedFromStarter,
  archivedAt: row.archivedAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const bodyRows = (templateId: string, version: number, bodies: AccountantMessageBodies, at: Date) =>
  (Object.entries(bodies) as [AccountantMessageLocale, string][]).map(([locale, body]) => ({ templateId, version, locale, body, createdAt: at }));

export function prismaAccountantMessageTemplates(client: () => PrismaClient): AccountantMessageTemplateRepository {
  return {
    list: async (accountantUserId) => {
      const rows = await client().accountantMessageTemplate.findMany({ where: { accountantUserId, archivedAt: null }, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }] });
      if (rows.length === 0) return [];
      const bodies = await client().accountantMessageTemplateBody.findMany({ where: { OR: rows.map((r) => ({ templateId: r.id, version: r.currentVersion })) } });
      return rows.map((r) => toRecord(r, r.currentVersion, toBodies(bodies.filter((b) => b.templateId === r.id && b.version === r.currentVersion))));
    },

    get: async (accountantUserId, id, version) => {
      const row = await client().accountantMessageTemplate.findFirst({ where: { id, accountantUserId } });
      if (!row) return null;
      const v = version ?? row.currentVersion;
      const bodies = await client().accountantMessageTemplateBody.findMany({ where: { templateId: id, version: v } });
      return bodies.length === 0 ? null : toRecord(row, v, toBodies(bodies));
    },

    create: async (input) => {
      const row = await translate(() =>
        client().$transaction(async (tx) => {
          const created = await tx.accountantMessageTemplate.create({
            data: { id: input.id, accountantUserId: input.accountantUserId, name: input.name, currentVersion: 1, copiedFromStarter: input.copiedFromStarter, createdAt: input.at, updatedAt: input.at },
          });
          await tx.accountantMessageTemplateBody.createMany({ data: bodyRows(input.id, 1, input.bodies, input.at) });
          return created;
        }),
      );
      return toRecord(row, 1, { ...input.bodies });
    },

    update: ({ accountantUserId, id, expectedVersion, name, bodies, at }) =>
      client().$transaction(async (tx) => {
        const row = await tx.accountantMessageTemplate.findFirst({ where: { id, accountantUserId, archivedAt: null } });
        if (!row) return { kind: 'not_found' as const };
        const next = expectedVersion + 1;
        const moved = await tx.accountantMessageTemplate.updateMany({
          where: { id, accountantUserId, archivedAt: null, currentVersion: expectedVersion },
          data: { currentVersion: next, updatedAt: at, ...(name !== undefined ? { name } : {}) },
        });
        if (moved.count === 0) {
          const current = await tx.accountantMessageTemplate.findUnique({ where: { id } });
          return current && current.archivedAt === null ? { kind: 'version_mismatch' as const, currentVersion: current.currentVersion } : { kind: 'not_found' as const };
        }
        const source = bodies ?? toBodies(await tx.accountantMessageTemplateBody.findMany({ where: { templateId: id, version: expectedVersion } }));
        await tx.accountantMessageTemplateBody.createMany({ data: bodyRows(id, next, source, at) });
        const fresh = (await tx.accountantMessageTemplate.findUnique({ where: { id } }))!;
        return { kind: 'updated' as const, template: toRecord(fresh, next, { ...source }) };
      }),

    archive: async ({ accountantUserId, id, at }) => {
      const owned = await client().accountantMessageTemplate.findFirst({ where: { id, accountantUserId }, select: { id: true } });
      if (!owned) return false;
      await client().accountantMessageTemplate.updateMany({ where: { id, accountantUserId, archivedAt: null }, data: { archivedAt: at, updatedAt: at } });
      return true;
    },

    getOfficeName: async (accountantUserId) => (await client().accountantMessageSettings.findUnique({ where: { accountantUserId } }))?.officeName ?? null,

    setOfficeName: async ({ accountantUserId, officeName, at }) => {
      await translate(() =>
        client().accountantMessageSettings.upsert({
          where: { accountantUserId },
          create: { accountantUserId, officeName, updatedAt: at },
          update: { officeName, updatedAt: at },
        }),
      );
    },
  };
}
