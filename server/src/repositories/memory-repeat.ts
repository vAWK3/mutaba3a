import type { RepeatOccurrenceRecord, RepeatScheduleRecord, RepeatScheduleRepository } from './ports.js';

const occurrenceKey = (scheduleId: string, date: string) => `${scheduleId}:${date}`;

/**
 * MUT-2008 (ADR-657): repeat schedules and their occurrence facts on the memory store. Like issued documents they are
 * not in the local-mode snapshot: signed out, nothing issued is persisted either. The issue's own step
 * (`issuedDocumentOf` before numbering, `markIssued` after the document) is called by the store's `issue`.
 */
export class MemoryRepeatSchedules implements RepeatScheduleRepository {
  readonly #schedules = new Map<string, RepeatScheduleRecord>();
  readonly #occurrences = new Map<string, RepeatOccurrenceRecord>();

  create: RepeatScheduleRepository['create'] = async (record) => {
    const row: RepeatScheduleRecord = { ...record, version: 1, updatedAt: record.createdAt };
    this.#schedules.set(row.id, row);
    return { ...row };
  };

  get: RepeatScheduleRepository['get'] = async (organizationId, id) => {
    const row = this.#schedules.get(id);
    return row && row.organizationId === organizationId ? { ...row } : null;
  };

  list: RepeatScheduleRepository['list'] = async (organizationId, filter) => {
    return [...this.#schedules.values()]
      .filter((r) => r.organizationId === organizationId && (!filter.customerId || r.customerId === filter.customerId) && (filter.withEnded || r.endedAt === null))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .map((r) => ({ ...r }));
  };

  update: RepeatScheduleRepository['update'] = async (organizationId, id, patch, at, expectedVersion) => {
    const row = this.#schedules.get(id);
    if (!row || row.organizationId !== organizationId) return { kind: 'not_found' };
    if (expectedVersion !== null && row.version !== expectedVersion) return { kind: 'version_mismatch', schedule: { ...row } };
    Object.assign(row, patch, { version: row.version + 1, updatedAt: at });
    return { kind: 'updated', schedule: { ...row } };
  };

  occurrencesOf: RepeatScheduleRepository['occurrencesOf'] = async (organizationId, scheduleIds) => {
    const wanted = new Set(scheduleIds);
    const out = new Map<string, RepeatOccurrenceRecord[]>();
    for (const o of this.#occurrences.values()) {
      if (o.organizationId !== organizationId || !wanted.has(o.scheduleId)) continue;
      out.set(o.scheduleId, [...(out.get(o.scheduleId) ?? []), { ...o }]);
    }
    return out;
  };

  skip: RepeatScheduleRepository['skip'] = async (input) => {
    const key = occurrenceKey(input.scheduleId, input.date);
    const existing = this.#occurrences.get(key);
    if (existing?.documentId) return { kind: 'issued', documentId: existing.documentId };
    if (!existing) this.#occurrences.set(key, { scheduleId: input.scheduleId, organizationId: input.organizationId, date: input.date, documentId: null, skippedAt: input.at, createdAt: input.at });
    return { kind: 'skipped' };
  };

  /** The document an occurrence was issued as, if any (the issue's check before numbering). */
  issuedDocumentOf(scheduleId: string, date: string): string | null {
    return this.#occurrences.get(occurrenceKey(scheduleId, date))?.documentId ?? null;
  }

  /** Records the occurrence as issued (a skipped one becomes issued). */
  markIssued(input: { organizationId: string; scheduleId: string; date: string; documentId: string; at: Date }): void {
    const key = occurrenceKey(input.scheduleId, input.date);
    const existing = this.#occurrences.get(key);
    this.#occurrences.set(key, { scheduleId: input.scheduleId, organizationId: input.organizationId, date: input.date, documentId: input.documentId, skippedAt: null, createdAt: existing?.createdAt ?? input.at });
  }

  dropOrganizations(ids: ReadonlySet<string>): void {
    for (const [id, r] of this.#schedules) if (ids.has(r.organizationId)) this.#schedules.delete(id);
    for (const [key, o] of this.#occurrences) if (ids.has(o.organizationId)) this.#occurrences.delete(key);
  }

  forgetUser(userId: string): void {
    for (const r of this.#schedules.values()) if (r.createdByUserId === userId) r.createdByUserId = null;
  }
}
