import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { seedPayroll } from '../qa-payroll-seed.js';

/** MUT-1207: the phone Employees QA seed: two employees, their documents, one payslip, and the same again on a re-run. */
describe('qa payroll seed (MUT-1207)', () => {
  async function world() {
    const store = new MemoryLedgerStore();
    const org = await store.organizations.create({ name: 'QA Payroll Business', slug: `qa-payroll-${Math.random().toString(36).slice(2, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `owner-${Math.random().toString(36).slice(2, 8)}@x.test`, displayName: 'Owner', passwordHash: 'x', locale: 'en', organizationId: org.id, personal: { name: 'P', slug: `p-${Math.random().toString(36).slice(2, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: new Date() });
    return { store, org, user };
  }

  it('makes two employees with documents and one payslip, and starts from there again after the flow added one', async () => {
    const { store, org, user } = await world();
    const written: string[] = [];
    const options = { organizationId: org.id, ownerUserId: user.id, at: new Date('2026-12-04T08:00:00Z'), put: async (key: string) => void written.push(key) };
    const first = await seedPayroll(store, options);
    expect(first).toMatchObject({ deleted: 0, payslips: 1 });
    expect((await store.payroll.listEmployees(org.id)).map((e) => e.firstName)).toEqual(['Amal', 'Samer']);
    const samer = (await store.payroll.listEmployees(org.id)).find((e) => e.firstName === 'Samer')!;
    const items = await store.payroll.listItems(org.id, samer.id);
    expect(items.find((i) => i.itemKey === 'il.id_card')?.status).toBe('UPLOADED');
    expect(items.find((i) => i.itemKey === 'il.form101')?.status).toBe('CONFIRMED');
    expect(items.find((i) => i.itemKey === 'il.bank_letter')?.status).toBe('PENDING');
    expect(await store.payroll.listLivePayslips(org.id, samer.id)).toHaveLength(1);
    expect(written).toHaveLength(4);

    // The flow adds an employee; the next run removes it and the seed is whole again.
    await store.payroll.createEmployee({ organizationId: org.id, firstName: 'Extra', lastName: 'Person', idNumberSealed: null, idNumberDigest: null, idNumberLast4: null, position: null, startOn: '2026-12-01', endOn: null, jurisdiction: 'IL', createdByUserId: user.id, items: [], at: new Date(), audit: [] });
    const second = await seedPayroll(store, options);
    expect(second.deleted).toBe(3);
    expect((await store.payroll.listEmployees(org.id)).map((e) => e.firstName)).toEqual(['Amal', 'Samer']);
  });
});
