import { describe, expect, it } from 'vitest';
import type { AuditEventInput, CreateBillInput, LedgerStore } from '../ports.js';

/**
 * MUT-313 (firm-books §7, D9): the date windows the VAT summary reads on the invoice basis: receivables by posting date and
 * bills by issue date, inclusive at both ends, on both stores.
 */
export function describeLedgerStoreVatFilterContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore VAT summary windows (MUT-313)`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (ms: number) => new Date(Date.UTC(2026, 10, 20, 10, 0, 0, ms));
    const noAudit = () => [] as AuditEventInput[];

    it('lists receivables by posting date and bills by issue date, both ends inclusive', async () => {
      const store = await makeStore();
      const firm = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const { user } = await store.users.create({ email: `v-${unique()}@firm.ps`, displayName: 'Sami', passwordHash: 'x', locale: 'en', organizationId: firm.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      const customer = await store.customers.create({ organizationId: firm.id, name: 'Haddad Trading', email: null, phone: null, notes: null, vatTreatment: null }, at(0));
      for (const postingDate of ['2026-08-31', '2026-09-01', '2026-10-31', '2026-11-01']) {
        await store.receivables.createAdjustment({ organizationId: firm.id, customerId: customer.id, projectId: null, currency: 'ILS', netMinor: 1000n, vatMinor: 170n, grossMinor: 1170n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1700, title: postingDate, dueDate: '2026-12-01', postingDate, postedAt: at(1), createdByUserId: user.id, requestId: null }, at(1));
      }
      const posted = await store.receivables.list(firm.id, { postedFrom: '2026-09-01', postedTo: '2026-10-31' }, { limit: 50, cursor: null });
      expect(posted.items.map((r) => r.postingDate).sort()).toEqual(['2026-09-01', '2026-10-31']);
      expect((await store.receivables.list(firm.id, { postedFrom: '2026-10-31' }, { limit: 50, cursor: null })).items).toHaveLength(2);

      const vendor = (await store.vendors.resolve({ organizationId: firm.id, name: `Supplier ${unique()}` }, at(0)))!;
      const bill = (issueDate: string): CreateBillInput => ({ organizationId: firm.id, vendorId: vendor.id, vendor: vendor.canonicalName, currency: 'ILS', grossMinor: 1170n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1700, netMinor: 1000n, vatMinor: 170n, issueDate, dueDate: '2026-12-31', title: issueDate, reference: null, notes: null, categoryId: null, createdByUserId: user.id, receiptId: null });
      for (const issueDate of ['2026-08-31', '2026-09-01', '2026-10-31', '2026-11-01']) await store.bills.create(bill(issueDate), at(2), noAudit);
      const issued = await store.bills.list(firm.id, { issuedFrom: '2026-09-01', issuedTo: '2026-10-31' }, { limit: 50, cursor: null });
      expect(issued.items.map((b) => b.issueDate).sort()).toEqual(['2026-09-01', '2026-10-31']);
      expect((await store.bills.list(firm.id, { issuedTo: '2026-08-31' }, { limit: 50, cursor: null })).items).toHaveLength(1);
    });
  });
}
