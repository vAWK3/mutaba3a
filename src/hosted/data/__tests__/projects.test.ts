import { describe, expect, it } from 'vitest';
import type { Project, ProjectCurrencyFigures, ProjectEntryChange } from '../../api/client';
import { checkProject, customerProjectRows, figureRows, inOtherProject, pickedCount, pickerRows, primaryAction, splitByStatus, undoPlan } from '../projects';

/** MUT-1457 (ADR-475): the pure rules of the portal's Projects. */

const project = (id: string, name: string, customerId: string | null, extra: Partial<Project> = {}): Project =>
  ({ id, name, customerId, currency: 'ILS', status: 'ACTIVE', version: 1, createdAt: `2026-12-0${id.length}T00:00:00Z`, updatedAt: '2026-12-01T00:00:00Z', archivedAt: null, startOn: null, endOn: null, notes: null, externalReference: null, vatTreatment: 'STANDARD_RATED', ...extra }) as unknown as Project;

describe('splitByStatus', () => {
  it('lists active projects by name and keeps archived ones apart', () => {
    const { active, archived } = splitByStatus([project('b', 'Beta', null), project('a', 'Alpha', null), project('z', 'Zed', null, { status: 'ARCHIVED' })]);
    expect(active.map((p) => p.name)).toEqual(['Alpha', 'Beta']);
    expect(archived.map((p) => p.name)).toEqual(['Zed']);
  });
});

describe('pickerRows', () => {
  const mine = project('1', 'Mine', 'c1');
  const free = project('22', 'Jordan trip', null);
  const other = project('333', 'Theirs', 'c2');
  const gone = project('4444', 'Old', 'c1', { status: 'ARCHIVED' });
  const all = [mine, free, other, gone];

  it('with a customer: theirs first, then no-customer, never the others until a search', () => {
    expect(pickerRows(all, { customerId: 'c1', query: '' }).map((r) => r.project.name)).toEqual(['Mine', 'Jordan trip']);
  });
  it('a search also finds another customer’s project and flags it', () => {
    const rows = pickerRows(all, { customerId: 'c1', query: 'the' });
    expect(rows.map((r) => [r.project.name, r.mismatch])).toEqual([['Theirs', true]]);
  });
  it('with no customer every active project is offered, archived never', () => {
    expect(pickerRows(all, { query: '' }).map((r) => r.project.name).sort()).toEqual(['Jordan trip', 'Mine', 'Theirs']);
  });
  it('a firm submitter sees every project (AC11)', () => {
    expect(pickerRows(all, { customerId: undefined, query: '' })).toHaveLength(3);
  });
});

describe('checkProject', () => {
  it('needs a name and an end that is not before the start', () => {
    expect(checkProject({ name: '  ', startOn: '', endOn: '' })).toEqual({ name: 'nameRequired' });
    expect(checkProject({ name: 'Trip', startOn: '2026-12-10', endOn: '2026-12-09' })).toEqual({ endOn: 'endBeforeStart' });
    expect(checkProject({ name: 'Trip', startOn: '2026-12-10', endOn: '2026-12-10' })).toEqual({});
  });
});

describe('figureRows', () => {
  const figures = (c: Partial<ProjectCurrencyFigures> & { currency: ProjectCurrencyFigures['currency'] }) => ({ income: null, expenses: '0', left: null, owed: '0', ...c }) as ProjectCurrencyFigures;
  it('keeps every currency apart and never a Left for a currency with no income', () => {
    const rows = figureRows([figures({ currency: 'ILS', income: '1000', expenses: '300', left: '700', owed: '200' }), figures({ currency: 'USD', expenses: '50' })]);
    expect(rows).toEqual([
      { currency: 'ILS', income: '1000', owed: '200', expenses: '300', left: '700' },
      { currency: 'USD', income: null, owed: null, expenses: '50', left: null },
    ]);
  });
  it('hides Owed when nothing is owed', () => {
    expect(figureRows([figures({ currency: 'ILS', income: '10', expenses: '0', left: '10', owed: '0.00' })])[0]?.owed).toBeNull();
  });
  it('is empty before the figures arrive', () => {
    expect(figureRows(undefined)).toEqual([]);
  });
});

describe('primaryAction', () => {
  it('Record income on a customer’s project, Log expense otherwise', () => {
    expect(primaryAction({ customerId: 'c1' })).toBe('income');
    expect(primaryAction({ customerId: null })).toBe('expense');
  });
});

describe('picked entries', () => {
  const picked = { expenseIds: ['e1', 'e2'], receivableIds: ['r1'], paymentIds: [] };
  const where: Record<string, string> = { e1: 'p-old', r1: 'p-target' };
  it('counts them all', () => expect(pickedCount(picked)).toBe(3));
  it('counts only those that sit on another project', () => {
    expect(inOtherProject(picked, (_k, id) => where[id], 'p-target')).toEqual({ count: 1, projectId: 'p-old' });
  });
});

describe('undoPlan', () => {
  it('removes what was new and puts moved entries back where they were', () => {
    const moved: ProjectEntryChange[] = [{ kind: 'expense', id: 'e1', fromProjectId: 'p-old' }];
    const plan = undoPlan({ expenseIds: ['e1', 'e2'], receivableIds: [], paymentIds: [] }, moved);
    expect(plan.remove.expenseIds).toEqual(['e2']);
    expect(plan.restore).toEqual([{ projectId: 'p-old', entries: { expenseIds: ['e1'], receivableIds: [], paymentIds: [] } }]);
  });
});

describe('customerProjectRows', () => {
  const summary = { currencies: [{ currency: 'ILS', projects: [{ projectId: 'a', outstanding: '100', paid: '50' }] }, { currency: 'USD', projects: [{ projectId: 'a', outstanding: '5', paid: '0' }] }] };
  it('lists the customer’s projects, active first, with money per currency', () => {
    const rows = customerProjectRows([project('a', 'Alpha', 'c1'), project('b', 'Beta', 'c1', { status: 'ARCHIVED' }), project('c', 'Gamma', 'c2'), project('d', 'Delta', 'c1')], 'c1', summary as never);
    expect(rows.map((r) => r.project.name)).toEqual(['Alpha', 'Delta', 'Beta']);
    expect(rows[0]?.money).toEqual([
      { currency: 'ILS', outstanding: '100', paid: '50' },
      { currency: 'USD', outstanding: '5', paid: '0' },
    ]);
    expect(rows[1]?.money).toEqual([]);
  });
});
