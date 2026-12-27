import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { mayReadHours } from './readers.js';

/**
 * MUT-2575 (ADR-780 d2): what the accountant's desk may know of filed months without opening one: which wait for payslips
 * (Waiting for you), and whether a month is still theirs to open (the bell). Holds no key to the figures. Every answer asks
 * the readers' rule now, so nobody with a role in the business, and nobody whose access ended, hears of a month.
 */
export interface HoursWaiting {
  profileId: string;
  month: string;
  /** Employees filed with no payslip, or one older than their hours. */
  employees: number;
  /** When the first of them arrived. */
  since: Date;
}

export interface HoursDesk {
  /** Of these clients, the months this person may read that still wait for a payslip, longest waiting first. */
  waiting(userId: string, profileIds: readonly string[]): Promise<HoursWaiting[]>;
  /** Whether this person may open the client's month now, and something is filed there for them. */
  opens(userId: string, profileId: string, month: string): Promise<boolean>;
}

export function createHoursDesk(options: { /** Beneath the guard. */ store: LedgerStore; officeOn: boolean; scanning: boolean }): HoursDesk {
  const { store, officeOn, scanning } = options;
  const reads = (userId: string, organization: Organization, grantId: string) => mayReadHours(store, userId, organization, grantId, officeOn);

  return {
    async waiting(userId, profileIds) {
      const rows = profileIds.length === 0 ? [] : await store.payrollHours.waiting({ organizationIds: profileIds, scanning });
      if (rows.length === 0) return [];
      const organizations = new Map((await store.organizations.getByIds([...new Set(rows.map((r) => r.organizationId))])).map((o) => [o.id, o]));
      const accesses = new Map(rows.map((r) => [r.grantId, r.organizationId]));
      const mine = new Set((await Promise.all([...accesses].map(async ([grantId, id]) => ((await reads(userId, organizations.get(id)!, grantId)) ? [grantId] : [])))).flat());
      // One row per client and month, also for somebody who works through two accesses to the same client.
      const months = new Map<string, HoursWaiting>();
      for (const { organizationId: profileId, month, grantId, employees, since } of rows) {
        if (!mine.has(grantId)) continue;
        const known = months.get(`${profileId}:${month}`);
        months.set(`${profileId}:${month}`, { profileId, month, employees: employees + (known?.employees ?? 0), since: known && known.since < since ? known.since : since });
      }
      return [...months.values()].sort((a, b) => a.since.getTime() - b.since.getTime() || a.month.localeCompare(b.month) || a.profileId.localeCompare(b.profileId));
    },

    async opens(userId, profileId, month) {
      const [organization, grantIds] = await Promise.all([store.organizations.getById(profileId), store.payrollHours.filedTo(profileId, month)]);
      if (!organization) return false;
      for (const grantId of grantIds) if (await reads(userId, organization, grantId)) return true;
      return false;
    },
  };
}
