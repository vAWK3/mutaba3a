import type { OfficeEntry, PrismaClient } from '@prisma/client';
import type { OfficeEntryRecord, OfficeEntryRepository, OfficeEntryType } from '../office-writes/entries.js';

/** MUT-1725: the office writer-of-record rows on Postgres (`office_entries`, unique per entity). */
function toOfficeEntry(row: OfficeEntry): OfficeEntryRecord {
  return {
    organizationId: row.organizationId,
    entityType: row.entityType as OfficeEntryType,
    entityId: row.entityId,
    officeOrganizationId: row.officeOrganizationId,
    createdByUserId: row.createdByUserId,
    updatedByUserId: row.updatedByUserId,
    recordedAt: row.recordedAt,
    amendedAt: row.amendedAt,
  };
}

export function prismaOfficeEntries(prisma: () => PrismaClient): OfficeEntryRepository {
  return {
    async note(input) {
      const fields = input.action === 'recorded' ? { createdByUserId: input.userId, recordedAt: input.at } : { updatedByUserId: input.userId, amendedAt: input.at };
      await prisma().officeEntry.upsert({
        where: { entityType_entityId: { entityType: input.entityType, entityId: input.entityId } },
        create: { organizationId: input.organizationId, entityType: input.entityType, entityId: input.entityId, officeOrganizationId: input.officeOrganizationId, ...fields },
        update: { officeOrganizationId: input.officeOrganizationId, ...fields },
      });
    },
    async listFor(organizationId, entityType, entityIds) {
      if (entityIds.length === 0) return [];
      const rows = await prisma().officeEntry.findMany({ where: { organizationId, entityType, entityId: { in: [...entityIds] } } });
      return rows.map(toOfficeEntry);
    },
  };
}
