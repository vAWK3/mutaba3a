import { monthOf, todayIn } from '../../dates.js';
import { ApiError } from '../../errors.js';
import type { Logger } from '../../logger.js';
import type { IntegrationProvider, LedgerStore, Organization } from '../../repositories/ports.js';
import type { HoursSealer, StoredFigures } from './figures.js';
import { accountantView, fileableGrants, mayReadHours } from './readers.js';
import type { FiledHours, HoursFilingRecord } from './records.js';
import { figuresOf, HOURS_LIMITS, type FilePayrollHoursRequest } from './schemas.js';
import type { HoursState } from './state.js';

/**
 * MUT-2431 (epic MUT-1747, ADR-780): approved months of hours from an HR app, on one accountant's desk. The only code that
 * opens or writes them. No answer, refusal, audit row or log line made here carries a figure, or says which one differs.
 */
export interface PayrollHoursOptions {
  /** Beneath the guard: the app has no person, and the readers' rule is checked here. */
  store: LedgerStore;
  sealer: HoursSealer;
  /** ACCOUNTANT_OFFICE: an office's staff work through its access. */
  officeOn: boolean;
  /** MUT-56: false only where no scanner exists; then a payslip counts as soon as it is filed. */
  scanning: boolean;
  /** Sends what was recorded at once, best effort. Null while PARTNER_WEBHOOKS is off. */
  announce: ((organizationId: string) => void) | null;
  logger: Pick<Logger, 'warn'>;
}

interface AppCall {
  provider: IntegrationProvider;
  organization: Organization;
}

const refused = (code: 'CONFLICT' | 'VALIDATION_FAILED', message: string, reason: string, employeeIds?: readonly string[]) => new ApiError(code, message, { reason, ...(employeeIds ? { employeeIds } : {}) });
const TELL_PAGE = 200;

export class PayrollHoursService {
  constructor(private readonly options: PayrollHoursOptions) {}

  private get store(): LedgerStore {
    return this.options.store;
  }

  /** Who a month can be filed to: only accesses somebody without a role in the business reads payroll through. */
  async accountants({ organization }: AppCall) {
    const grants = await fileableGrants(this.store, organization, this.options.officeOn);
    return { items: await Promise.all(grants.map((g) => accountantView(this.store, organization, g))) };
  }

  /** All or nothing. The same call again writes nothing. */
  async file(call: AppCall & { month: string; now: Date; requestId: string | null }, body: FilePayrollHoursRequest): Promise<{ filed: Array<FiledHours & { state: HoursState }> }> {
    const { organization, provider, month, now } = call;
    if (body.month !== month) throw new ApiError('VALIDATION_FAILED', 'The month is not the one in the address', { field: 'month' });
    if (month > monthOf(todayIn(organization.timezone, now))) throw refused('VALIDATION_FAILED', 'This month has not started', 'MONTH_IN_FUTURE');
    // The people directory's ids are lower case; an app may write them either way.
    const employees = body.employees.map((e) => ({ ...e, employeeId: e.employeeId.toLowerCase() }));
    const tooLong = employees.filter((e) => e.perDay.some((d) => d.minutes > HOURS_LIMITS.minutesPerDay)).map((e) => e.employeeId);
    if (tooLong.length > 0) throw refused('VALIDATION_FAILED', `A day has more than ${HOURS_LIMITS.minutesPerDay} minutes`, 'DAY_TOO_LONG', tooLong);

    const grantId = body.accountantId.toLowerCase();
    const grants = await fileableGrants(this.store, organization, this.options.officeOn);
    if (grants.length === 0) throw refused('CONFLICT', 'No accountant can read this business’s payroll', 'NO_ACCOUNTANT');
    const changed = () => refused('CONFLICT', 'This is not a current accountant of the business; read them again', 'ACCOUNTANT_CHANGED');
    if (!grants.some((g) => g.id === grantId)) throw changed();

    const { sealer } = this.options;
    const result = await this.store.payrollHours.file({
      organizationId: organization.id,
      provider,
      month,
      grantId,
      at: now,
      entries: employees.map((e) => {
        const figures = figuresOf(e);
        return { employeeId: e.employeeId, version: e.version, digest: sealer.digest({ organizationId: organization.id, employeeId: e.employeeId, month }, figures), seal: (before) => sealer.seal(figures, before) };
      }),
      auditFor: ({ employeeId, filingId, version, outcome }) => ({ organizationId: organization.id, actorType: 'SYSTEM', actorId: null, action: `payroll.hours.${outcome}`, entityType: 'payroll_hours', entityId: filingId, metadata: { employeeId, month, version, provider }, requestId: call.requestId }),
    });
    if (result.kind === 'accountant_changed') throw changed();
    if (result.kind === 'refused') {
      const { reason, employeeIds } = result;
      if (reason === 'VERSION_OLD') throw refused('CONFLICT', 'A higher version is filed', reason, employeeIds);
      if (reason === 'VERSION_REUSED') throw refused('CONFLICT', 'This version was filed with other figures', reason, employeeIds);
      throw refused('VALIDATION_FAILED', reason === 'EMPLOYEE_UNKNOWN' ? 'Not in this business’s people directory' : 'Not employed in this month', reason, employeeIds);
    }
    const states = new Map((await this.read(call, { month }, now)).map((f) => [f.employeeId, f.state]));
    return { filed: result.filed.map((f) => ({ ...f, state: states.get(f.employeeId) ?? 'hours_filed' })) };
  }

  /** The state of every employee filed for the month, brought up to date first. */
  async month(call: AppCall, month: string, now: Date, portalOrigin: string) {
    return this.views(call, await this.read(call, { month }, now), portalOrigin);
  }

  async filing(call: AppCall, filingId: string, now: Date, portalOrigin: string) {
    const [view] = await this.views(call, await this.read(call, { filingId: filingId.toLowerCase() }, now), portalOrigin);
    if (!view) throw new ApiError('NOT_FOUND', 'Not found');
    return view;
  }

  private async read({ organization, provider }: AppCall, which: { month: string } | { filingId: string }, now: Date): Promise<HoursFilingRecord[]> {
    for (const id of await this.tell({ organizationId: organization.id, provider }, now)) this.options.announce?.(id);
    return this.store.payrollHours.list(organization.id, provider, which);
  }

  private async views({ organization }: AppCall, filings: readonly HoursFilingRecord[], portalOrigin: string) {
    const current = new Set(filings.length === 0 ? [] : (await fileableGrants(this.store, organization, this.options.officeOn)).map((g) => g.id));
    return filings.map((f) => ({
      filingId: f.id,
      employeeId: f.employeeId,
      month: f.month,
      version: f.version,
      state: f.state,
      stateVersion: f.stateVersion,
      accountantCurrent: f.grantId !== null && current.has(f.grantId),
      payslipFiledAt: f.payslipFiledAt?.toISOString() ?? null,
      payslipOutdated: f.payslipFiledAt !== null && f.payslipFiledAt < f.figuresAt,
      paidOn: f.paidOn,
      url: `${portalOrigin}/p/${organization.id}/you/employees?employee=${f.employeeId}`,
    }));
  }

  /**
   * Compares every filing in scope with what its app was last told and records one event for each that moved. Safe to stop
   * and to run twice at once: each filing is its own transaction, and what is left is found again. Answers the profiles
   * that have something new to send.
   */
  async tell(scope: { organizationId?: string; provider?: IntegrationProvider }, at: Date, goOn: () => boolean = () => true): Promise<Set<string>> {
    const { scanning } = this.options;
    const told = new Set<string>();
    for (let after: string | null = null; ; ) {
      const page = await this.store.payrollHours.untold({ ...scope, scanning, after, limit: TELL_PAGE });
      for (const { id, organizationId } of page) {
        if (!goOn()) return told;
        if (await this.store.payrollHours.tell({ filingId: id, scanning, at })) told.add(organizationId);
      }
      if (page.length < TELL_PAGE) return told;
      after = page.at(-1)!.id;
    }
  }

  /** After a payslip was filed, withdrawn or linked. The person's own action stands whatever happens here; the minute's job tells what this didn't. */
  async payslipChanged(organizationId: string, at: Date): Promise<void> {
    try {
      for (const id of await this.tell({ organizationId }, at)) this.options.announce?.(id);
    } catch (err) {
      this.options.logger.warn({ err, organizationId }, 'payroll hours: a payslip change was not told; the next check will');
    }
  }

  /** The month's figures for a person who may read them, checked now; anybody else gets none. No route calls it yet (MUT-2575). */
  async readable(userId: string, organization: Organization, month: string): Promise<Array<{ filingId: string; employeeId: string; version: number; figuresAt: Date } & StoredFigures>> {
    const out: Awaited<ReturnType<PayrollHoursService['readable']>> = [];
    for (const grant of (await this.store.accountantGrants.listByOrganization(organization.id)).filter((g) => g.status === 'ACTIVE')) {
      if (!(await mayReadHours(this.store, userId, organization, grant.id, this.options.officeOn))) continue;
      for (const { id, employeeId, version, figuresAt, figuresSealed } of await this.store.payrollHours.sealedFor(organization.id, month, grant.id)) {
        const stored = this.options.sealer.open(figuresSealed);
        if (stored) out.push({ filingId: id, employeeId, version, figuresAt, ...stored });
      }
    }
    return out;
  }
}
