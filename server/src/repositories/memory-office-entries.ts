import type { OfficeEntryRecord, OfficeEntryRepository, OfficeEntryType, OfficeEntryWrite } from '../office-writes/entries.js';

/** MUT-1725: the office writer-of-record rows, in memory (tests and the local server). */
export class MemoryOfficeEntries implements OfficeEntryRepository {
  private readonly rows = new Map<string, OfficeEntryRecord>();

  private static keyOf(entityType: OfficeEntryType, entityId: string): string {
    return `${entityType}:${entityId}`;
  }

  async note(input: OfficeEntryWrite): Promise<void> {
    const key = MemoryOfficeEntries.keyOf(input.entityType, input.entityId);
    const row = this.rows.get(key) ?? { organizationId: input.organizationId, entityType: input.entityType, entityId: input.entityId, officeOrganizationId: null, createdByUserId: null, updatedByUserId: null, recordedAt: null, amendedAt: null };
    row.officeOrganizationId = input.officeOrganizationId;
    if (input.action === 'recorded') {
      row.createdByUserId = input.userId;
      row.recordedAt = input.at;
    } else {
      row.updatedByUserId = input.userId;
      row.amendedAt = input.at;
    }
    this.rows.set(key, row);
  }

  async listFor(organizationId: string, entityType: OfficeEntryType, entityIds: readonly string[]): Promise<OfficeEntryRecord[]> {
    return entityIds.flatMap((id) => {
      const row = this.rows.get(MemoryOfficeEntries.keyOf(entityType, id));
      return row && row.organizationId === organizationId ? [{ ...row }] : [];
    });
  }

  /** The account-deletion purge: who wrote is SET NULL, as the Postgres foreign keys do. */
  forgetPerson(userId: string): void {
    for (const row of this.rows.values()) {
      if (row.createdByUserId === userId) row.createdByUserId = null;
      if (row.updatedByUserId === userId) row.updatedByUserId = null;
    }
  }
}
