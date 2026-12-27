import type { IsoDate } from '../../dates.js';
import type { AuditEventInput, IntegrationProvider } from '../../repositories/ports.js';
import { activeInMonth } from '../month.js';
import type { HoursState } from './state.js';

/** MUT-2431 (ADR-780): what the store keeps of a filed month, and how a call to file is decided. */
export type HoursOutcome = 'filed' | 'unchanged' | 'replaced' | 'moved';

/** One employee's month in a call. */
export interface HoursEntry {
  employeeId: string;
  version: number;
  digest: string;
  /** The value to store; `before` is the sealed value it replaces, when the same accountant has it. */
  seal(before: string | null): string;
}

export interface FiledHours {
  employeeId: string;
  filingId: string;
  version: number;
  outcome: HoursOutcome;
}

export type HoursRefusal =
  | { kind: 'accountant_changed' }
  | { kind: 'refused'; reason: 'EMPLOYEE_UNKNOWN' | 'EMPLOYEE_NOT_ACTIVE_IN_MONTH' | 'VERSION_OLD' | 'VERSION_REUSED'; employeeIds: string[] };

export interface FileHoursInput {
  organizationId: string;
  provider: IntegrationProvider;
  month: string;
  /** The accountant's access it is filed to; checked again inside the transaction. */
  grantId: string;
  entries: readonly HoursEntry[];
  at: Date;
  /** One audit row per employee written; never for `unchanged`. */
  auditFor(filed: FiledHours): AuditEventInput;
}

/** A filing as the app may read it: no figure, and nothing sealed. The state is what the app was last told. */
export interface HoursFilingRecord {
  id: string;
  employeeId: string;
  month: string;
  version: number;
  grantId: string | null;
  /** When the current version arrived. */
  figuresAt: Date;
  state: HoursState;
  stateVersion: number;
  payslipFiledAt: Date | null;
  paidOn: IsoDate | null;
}

/** A filing's sealed figures, for the accountant it was filed to. */
export interface SealedHoursRecord {
  id: string;
  employeeId: string;
  version: number;
  figuresAt: Date;
  figuresSealed: string;
  /** When the live payslip was filed; null when there is none or its file failed the scan (a scan still running counts). */
  payslipAt: Date | null;
}

/** MUT-2575: a month's employees filed to one access that still wait for a payslip. */
export interface HoursWaitingRecord {
  organizationId: string;
  month: string;
  grantId: string;
  employees: number;
  /** When the first of them arrived. */
  since: Date;
}

export interface PayrollHoursRepository {
  /** One transaction: every employee's month is written, or none is. */
  file(input: FileHoursInput): Promise<{ kind: 'ok'; filed: FiledHours[] } | HoursRefusal>;
  /** The app's filings of a month, or the one named, by employee id; a deleted employee's are left out. */
  list(organizationId: string, provider: IntegrationProvider, which: { month: string } | { filingId: string }): Promise<HoursFilingRecord[]>;
  /**
   * Filings of CONNECTED apps that stand elsewhere than the app was told, by id after `after`. `scanning` false: a file
   * counts without a scan (no scanner on this server).
   */
  untold(input: { organizationId?: string; provider?: IntegrationProvider; scanning: boolean; after: string | null; limit: number }): Promise<Array<{ id: string; organizationId: string }>>;
  /** One transaction: compares again, raises `stateVersion` and records the event. False: nothing to tell, or not connected. */
  tell(input: { filingId: string; scanning: boolean; at: Date }): Promise<boolean>;
  /** The month's sealed figures filed to this access. */
  sealedFor(organizationId: string, month: string, grantId: string, scanning: boolean): Promise<SealedHoursRecord[]>;
  /** MUT-2575: the accesses a month is filed to now, deleted employees left out. */
  filedTo(organizationId: string, month: string): Promise<string[]>;
  /** MUT-2575: across these businesses, each month and access with an employee whose payslip is missing or older than their hours. One grouped read; nothing sealed. */
  waiting(input: { organizationIds: readonly string[]; scanning: boolean }): Promise<HoursWaitingRecord[]>;
  /** MUT-2575: stores the audit row unless this person already read this month since `dayStart`; true when it was stored. */
  recordView(input: { organizationId: string; month: string; userId: string; dayStart: Date; at: Date; audit: AuditEventInput }): Promise<boolean>;
}

/**
 * Every employee's outcome, or the one refusal that stops the whole call. Nothing here opens a figure: the digests say
 * whether they are the same.
 */
export function decideHours(
  entries: readonly HoursEntry[],
  employees: ReadonlyMap<string, { startOn: IsoDate; endOn: IsoDate | null }>,
  existing: ReadonlyMap<string, { version: number; figuresDigest: string; grantId: string | null }>,
  call: { month: string; grantId: string },
): { kind: 'ok'; outcomes: Map<string, HoursOutcome> } | Extract<HoursRefusal, { kind: 'refused' }> {
  const refused = (reason: Extract<HoursRefusal, { kind: 'refused' }>['reason'], test: (e: HoursEntry) => boolean) => {
    const employeeIds = entries.filter(test).map((e) => e.employeeId);
    return employeeIds.length > 0 ? ({ kind: 'refused', reason, employeeIds } as const) : null;
  };
  const refusal =
    refused('EMPLOYEE_UNKNOWN', (e) => !employees.has(e.employeeId)) ??
    refused('EMPLOYEE_NOT_ACTIVE_IN_MONTH', (e) => !activeInMonth(employees.get(e.employeeId)!, call.month)) ??
    refused('VERSION_OLD', (e) => e.version < (existing.get(e.employeeId)?.version ?? 0)) ??
    refused('VERSION_REUSED', (e) => existing.get(e.employeeId)?.version === e.version && existing.get(e.employeeId)!.figuresDigest !== e.digest);
  if (refusal) return refusal;
  const outcomeOf = (e: HoursEntry): HoursOutcome => {
    const row = existing.get(e.employeeId);
    if (!row) return 'filed';
    if (row.version < e.version) return 'replaced';
    return row.grantId === call.grantId ? 'unchanged' : 'moved';
  };
  return { kind: 'ok', outcomes: new Map(entries.map((e) => [e.employeeId, outcomeOf(e)])) };
}
