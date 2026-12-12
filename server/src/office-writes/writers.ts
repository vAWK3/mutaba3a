import type { LedgerStore } from '../repositories/ports.js';
import type { OfficeEntryType, OfficeWriter } from './entries.js';

/**
 * MUT-1725 (ADR-512 d5): "Added by ‹office›" for reads. The entries among `ids` an office wrote on the profile, each with
 * the office's name (one read for the entries, one per distinct office: almost always one). Never the person (B12).
 * Ids the office never wrote are absent, and their reads carry no `createdBy`.
 */
export async function officeWritersOf(store: LedgerStore, organizationId: string, type: OfficeEntryType, ids: readonly string[]): Promise<Map<string, OfficeWriter>> {
  if (ids.length === 0) return new Map();
  const entries = await store.officeEntries.listFor(organizationId, type, ids);
  if (entries.length === 0) return new Map();
  const officeIds = [...new Set(entries.flatMap((e) => (e.officeOrganizationId ? [e.officeOrganizationId] : [])))];
  const offices = await Promise.all(officeIds.map((id) => store.organizations.getById(id)));
  const nameOf = new Map(offices.flatMap((o) => (o ? [[o.id, o.name] as const] : [])));
  return new Map(entries.map((e) => [e.entityId, { kind: 'office' as const, name: e.officeOrganizationId ? (nameOf.get(e.officeOrganizationId) ?? null) : null }]));
}

/** The office writers of a mixed page (the entries feed): grouped by profile and type, one `officeWritersOf` per group. */
export async function officeWritersOfRows(store: LedgerStore, rows: ReadonlyArray<{ organizationId: string; type: OfficeEntryType; id: string }>): Promise<Map<string, OfficeWriter>> {
  const groups = new Map<string, { organizationId: string; type: OfficeEntryType; ids: string[] }>();
  for (const row of rows) {
    const key = `${row.organizationId}:${row.type}`;
    const group = groups.get(key) ?? { organizationId: row.organizationId, type: row.type, ids: [] };
    group.ids.push(row.id);
    groups.set(key, group);
  }
  const maps = await Promise.all([...groups.values()].map((g) => officeWritersOf(store, g.organizationId, g.type, g.ids)));
  return new Map(maps.flatMap((m) => [...m]));
}

/** The `createdBy` field of one read, spread into it: present only for an entry an office wrote. */
export function officeWriterField(writers: ReadonlyMap<string, OfficeWriter>, id: string): { createdBy?: OfficeWriter } {
  const writer = writers.get(id);
  return writer ? { createdBy: writer } : {};
}
