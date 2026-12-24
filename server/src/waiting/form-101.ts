import type { Form101VersionRecord } from '../payroll/form101/repository.js';
import type { LedgerStore } from '../repositories/ports.js';
import { item, type WaitingItem } from './types.js';

/** Signed forms waiting for a check, by the employee's name. `clients` names whose each is, on the desk. */
export async function form101Items(store: Pick<LedgerStore, 'payroll'>, versions: readonly Form101VersionRecord[], clients: ReadonlyMap<string, string> | null): Promise<WaitingItem[]> {
  const profiles = [...new Set(versions.map((v) => v.organizationId))];
  const employees = new Map((await Promise.all(profiles.map((id) => store.payroll.listEmployees(id)))).flat().map((e) => [e.id, e]));
  return versions.map((v) => {
    const e = employees.get(v.employeeId);
    const name = [e?.firstName, e?.lastName].filter(Boolean).join(' ');
    return item({
      id: `form_101:${v.id}`,
      action: 'CHECK',
      opens: { kind: 'FORM_101', id: v.id, params: { employeeId: v.employeeId, taxYear: String(v.taxYear) } },
      party: name || null,
      at: v.lockedAt?.toISOString() ?? null,
      client: clients ? { profileId: v.organizationId, name: clients.get(v.organizationId) ?? '' } : null,
    });
  });
}
