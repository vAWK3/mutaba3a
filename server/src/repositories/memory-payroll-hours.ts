import { randomUUID } from 'node:crypto';
import type { IsoDate } from '../dates.js';
import { decideHours, type FiledHours, type HoursWaitingRecord, type PayrollHoursRepository } from '../payroll/hours/records.js';
import { eventOf, standingOf, stateOf, type HoursEventType, type HoursStanding, type PayslipScan } from '../payroll/hours/state.js';
import type { AuditEventInput, EmployeeRecord, IntegrationProvider } from './ports.js';

interface FilingRow extends HoursStanding {
  id: string;
  organizationId: string;
  employeeId: string;
  month: string;
  provider: IntegrationProvider;
  grantId: string;
  version: number;
  figuresSealed: string;
  figuresDigest: string;
  figuresAt: Date;
  stateVersion: number;
}

/** What the rest of the memory store tells it (Postgres joins these). */
export interface PayrollHoursSources {
  employee(id: string): EmployeeRecord | undefined;
  livePayslip(organizationId: string, employeeId: string, month: string, scanning: boolean): { id: string; scan: PayslipScan; paidOn: IsoDate | null } | null;
  payslipFiledAt(payslipId: string): Date | null;
  grantActive(grantId: string, organizationId: string): boolean;
  connected(organizationId: string, provider: IntegrationProvider): boolean;
  audit(rows: readonly AuditEventInput[], at: Date): void;
  auditRows(organizationId: string): ReadonlyArray<AuditEventInput & { createdAt: Date }>;
  record(event: { organizationId: string; type: HoursEventType; version: number; entityId: string; provider: IntegrationProvider; at: Date }): void;
}

/**
 * MUT-2431 (ADR-780): months of hours in memory, one definition with Postgres' (the shared contract tests). Each method is
 * synchronous between its reads and writes, standing in for the transaction.
 */
export function memoryPayrollHours(sources: PayrollHoursSources): { repository: PayrollHoursRepository; dropEmployee(employeeId: string): void; dropProfiles(deleted: ReadonlySet<string>): void } {
  const rows = new Map<string, FilingRow>();
  const live = (r: FilingRow) => sources.employee(r.employeeId)?.deletedAt === null;
  const byEmployee = (a: { employeeId: string }, b: { employeeId: string }) => (a.employeeId < b.employeeId ? -1 : 1);
  const nowOf = (r: FilingRow, scanning: boolean) => standingOf(sources.livePayslip(r.organizationId, r.employeeId, r.month, scanning), r.payslipId);
  const payslipAt = (r: FilingRow, scanning: boolean) => {
    const slip = sources.livePayslip(r.organizationId, r.employeeId, r.month, scanning);
    return slip && slip.scan !== 'failed' ? sources.payslipFiledAt(slip.id) : null;
  };
  const eventFor = (r: FilingRow, scanning: boolean) => (live(r) && sources.connected(r.organizationId, r.provider) ? eventOf(r, nowOf(r, scanning)) : null);

  const repository: PayrollHoursRepository = {
    file: async (input) => {
      const { organizationId, provider, month, grantId, at } = input;
      if (!sources.grantActive(grantId, organizationId)) return { kind: 'accountant_changed' };
      const staff = new Map(input.entries.flatMap((e) => {
        const found = sources.employee(e.employeeId);
        return found && found.organizationId === organizationId && !found.deletedAt ? [[found.id, found] as const] : [];
      }));
      const existing = new Map([...rows.values()].filter((r) => r.organizationId === organizationId && r.month === month).map((r) => [r.employeeId, r]));
      const decided = decideHours(input.entries, staff, existing, { month, grantId });
      if (decided.kind === 'refused') return decided;
      const filed: FiledHours[] = input.entries.map((e) => ({ employeeId: e.employeeId, filingId: existing.get(e.employeeId)?.id ?? randomUUID(), version: e.version, outcome: decided.outcomes.get(e.employeeId)! }));
      input.entries.forEach((entry, i) => {
        const { filingId: id, outcome } = filed[i]!;
        const row = existing.get(entry.employeeId);
        const { employeeId, version, digest: figuresDigest } = entry;
        if (outcome === 'filed') rows.set(id, { id, organizationId, employeeId, month, provider, grantId, version, figuresDigest, figuresSealed: entry.seal(null), figuresAt: at, stateVersion: 1, payslipId: null, paidOn: null });
        // A new accountant never sees what an earlier one was shown.
        else if (outcome !== 'unchanged') Object.assign(row!, { figuresSealed: entry.seal(row!.grantId === grantId ? row!.figuresSealed : null), figuresDigest, version, grantId, ...(outcome === 'replaced' ? { figuresAt: at } : {}) });
      });
      sources.audit(filed.filter((f) => f.outcome !== 'unchanged').map((f) => input.auditFor(f)), at);
      return { kind: 'ok', filed };
    },

    list: async (organizationId, provider, which) =>
      [...rows.values()]
        .filter((r) => r.organizationId === organizationId && r.provider === provider && live(r) && ('month' in which ? r.month === which.month : r.id === which.filingId))
        .sort(byEmployee)
        .map((r) => ({ id: r.id, employeeId: r.employeeId, month: r.month, version: r.version, grantId: r.grantId, figuresAt: r.figuresAt, state: stateOf(r), stateVersion: r.stateVersion, payslipFiledAt: r.payslipId ? sources.payslipFiledAt(r.payslipId) : null, paidOn: r.paidOn })),

    untold: async ({ organizationId, provider, scanning, after, limit }) =>
      [...rows.values()]
        .filter((r) => (!organizationId || r.organizationId === organizationId) && (!provider || r.provider === provider) && (after === null || r.id > after) && eventFor(r, scanning) !== null)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit)
        .map(({ id, organizationId: of }) => ({ id, organizationId: of })),

    tell: async ({ filingId, scanning, at }) => {
      const row = rows.get(filingId);
      const type = row ? eventFor(row, scanning) : null;
      if (!row || !type) return false;
      Object.assign(row, nowOf(row, scanning), { stateVersion: row.stateVersion + 1 });
      sources.record({ organizationId: row.organizationId, type, version: row.stateVersion, entityId: row.id, provider: row.provider, at });
      return true;
    },

    sealedFor: async (organizationId, month, grantId, scanning) =>
      [...rows.values()]
        .filter((r) => r.organizationId === organizationId && r.month === month && r.grantId === grantId && live(r))
        .sort(byEmployee)
        .map((r) => ({ id: r.id, employeeId: r.employeeId, version: r.version, figuresAt: r.figuresAt, figuresSealed: r.figuresSealed, payslipAt: payslipAt(r, scanning) })),

    filedTo: async (organizationId, month) => [...new Set([...rows.values()].filter((r) => r.organizationId === organizationId && r.month === month && live(r)).map((r) => r.grantId))].sort(),

    waiting: async ({ organizationIds, scanning }) => {
      const groups = new Map<string, HoursWaitingRecord>();
      for (const r of rows.values()) {
        const slip = organizationIds.includes(r.organizationId) && live(r) ? payslipAt(r, scanning) : r.figuresAt;
        if (slip !== null && slip >= r.figuresAt) continue;
        const key = `${r.organizationId}:${r.month}:${r.grantId}`;
        const known = groups.get(key);
        groups.set(key, { organizationId: r.organizationId, month: r.month, grantId: r.grantId, employees: (known?.employees ?? 0) + 1, since: known && known.since < r.figuresAt ? known.since : r.figuresAt });
      }
      return [...groups.values()].sort((a, b) => a.since.getTime() - b.since.getTime() || a.month.localeCompare(b.month) || a.grantId.localeCompare(b.grantId));
    },

    recordView: async ({ organizationId, month, userId, dayStart, at, audit }) => {
      const seen = sources.auditRows(organizationId).some((e) => e.entityType === audit.entityType && e.action === audit.action && e.actorId === userId && (e.metadata as { month?: string } | null | undefined)?.month === month && e.createdAt >= dayStart);
      if (!seen) sources.audit([audit], at);
      return !seen;
    },
  };

  const drop = (gone: (r: FilingRow) => boolean) => {
    for (const [id, row] of rows) if (gone(row)) rows.delete(id);
  };
  return { repository, dropEmployee: (employeeId) => drop((r) => r.employeeId === employeeId), dropProfiles: (deleted) => drop((r) => deleted.has(r.organizationId)) };
}
