import type { PartnerDevice, Prisma, PrismaClient } from '@prisma/client';
import type { PartnerDeviceRecord, PartnerDeviceRepository } from '../platform/devices/records.js';
import { auditRows, lockOrganization } from './prisma.js';

const toDevice = (row: PartnerDevice): PartnerDeviceRecord => ({ ...row, scopes: row.scopes as PartnerDeviceRecord['scopes'] });

/** MUT-1176: the partner devices on Postgres. */
export function prismaPartnerDevices(db: () => PrismaClient): PartnerDeviceRepository {
  const nullable = (row: PartnerDevice | null) => (row ? toDevice(row) : null);
  return {
    create: ({ max, audit, at, ...input }) =>
      db().$transaction(async (tx) => {
        // The profile's lock: two pairings at once take two numbers, and the cap holds.
        await lockOrganization(tx, input.organizationId);
        const standing: Prisma.PartnerDeviceWhereInput = { organizationId: input.organizationId, OR: [{ status: 'ACTIVE' }, { status: 'PENDING', codeExpiresAt: { gt: at } }] };
        if ((await tx.partnerDevice.count({ where: standing })) >= max) return null;
        const last = await tx.partnerDevice.aggregate({ where: { organizationId: input.organizationId }, _max: { number: true } });
        const row = await tx.partnerDevice.create({ data: { ...input, number: (last._max.number ?? 0) + 1, status: 'PENDING', createdAt: at } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return toDevice(row);
      }),
    findByCodeDigest: async (codeDigest) => nullable(await db().partnerDevice.findUnique({ where: { codeDigest } })),
    findByPrefix: async (prefix) => nullable(await db().partnerDevice.findUnique({ where: { prefix } })),
    getById: async (organizationId, id) => nullable(await db().partnerDevice.findFirst({ where: { id, organizationId } })),
    list: async (organizationId) => (await db().partnerDevice.findMany({ where: { organizationId }, orderBy: { number: 'desc' } })).map(toDevice),
    activate: ({ id, codeDigest, at, audit, ...token }) =>
      db().$transaction(async (tx) => {
        const { count } = await tx.partnerDevice.updateMany({ where: { id, status: 'PENDING', codeDigest, codeExpiresAt: { gt: at } }, data: { ...token, status: 'ACTIVE', codeDigest: null, activatedAt: at } });
        if (count === 0) return null;
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return toDevice(await tx.partnerDevice.findUniqueOrThrow({ where: { id } }));
      }),
    revoke: ({ organizationId, id, reason, byUserId, at, audit }) =>
      db().$transaction(async (tx) => {
        const { count } = await tx.partnerDevice.updateMany({ where: { id, organizationId, status: { not: 'REVOKED' } }, data: { status: 'REVOKED', codeDigest: null, revokedAt: at, revokedReason: reason, revokedByUserId: byUserId } });
        if (count > 0 && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        const row = await tx.partnerDevice.findFirst({ where: { id, organizationId } });
        return row ? { device: toDevice(row), changed: count > 0 } : null;
      }),
    touch: async (id, at) => {
      await db().partnerDevice.updateMany({ where: { id }, data: { lastUsedAt: at } });
    },
  };
}
