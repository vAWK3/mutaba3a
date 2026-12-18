import type { IncomeInvoice, IncomeInvoiceDailyGroup } from '../../api/client';

/** MUT-509: an inbox item as the server lists it, To review and read, with only what a test names changed. */
export function invoiceItem(overrides: Partial<IncomeInvoice> & { fields?: Partial<IncomeInvoice['fields']> } = {}): IncomeInvoice {
  const { fields, ...rest } = overrides;
  return {
    id: 'inv-1',
    status: 'TO_REVIEW',
    version: 1,
    filename: '3381.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1000,
    uploadBatchId: null,
    source: 'upload',
    createdAt: '2026-12-03T09:00:00.000Z',
    scanStatus: 'CLEAN',
    reading: 'done',
    readFailReason: null,
    editedFields: [],
    issuer: { name: 'Haddad & Partners', registrationNo: '514000000' },
    billToYou: false,
    draft: false,
    copy: false,
    rateUnusual: false,
    suggestion: { action: 'add', candidates: [] },
    matchedCustomer: null,
    duplicateOf: null,
    dailyGroup: null,
    outcome: null,
    approvedAt: null,
    discardedAt: null,
    ...rest,
    fields: {
      number: '3381',
      documentDate: '2026-12-03',
      dueDate: '2027-01-02',
      currency: 'ILS',
      netMinor: '100000',
      vatMinor: '18000',
      grossMinor: '118000',
      vatRateBasisPoints: 1800,
      docType: 'TAX_INVOICE',
      billedToName: 'Nujoum Trading',
      billedToRegistrationNo: null,
      ...fields,
    },
  } as IncomeInvoice;
}

/** A walk-in receipt of one day, in the day's group. */
export function walkIn(id: string, day: string, gross: string, overrides: Partial<IncomeInvoice> & { fields?: Partial<IncomeInvoice['fields']> } = {}): IncomeInvoice {
  return invoiceItem({
    id,
    filename: `${id}.jpg`,
    mimeType: 'image/jpeg',
    dailyGroup: `daily:${day}:ILS`,
    suggestion: { action: 'daily', candidates: [] },
    ...overrides,
    fields: { number: id, documentDate: day, dueDate: null, docType: 'RECEIPT', grossMinor: gross, netMinor: null, vatMinor: null, vatRateBasisPoints: 1800, billedToName: null, ...overrides.fields },
  });
}

export function dailyGroup(day: string, count: number, totalMinor: string, complete = true): IncomeInvoiceDailyGroup {
  return { key: `daily:${day}:ILS`, date: day, currency: 'ILS', count, totalMinor, complete };
}

/**
 * The ux.md sample (9 items): an attach, an invoice-receipt attach, a new client, three walk-ins of 3 Dec, a Z report of
 * 2 Dec, a duplicate and a bill to you.
 */
export function uxSample(): { items: IncomeInvoice[]; dailyGroups: IncomeInvoiceDailyGroup[] } {
  const items = [
    invoiceItem({ id: 'a-3381', suggestion: { action: 'attach', candidates: [{ entryKind: 'OWED', entryId: 'rcv-1' }] }, matchedCustomer: { id: 'c-1', name: 'Nujoum Trading' } }),
    invoiceItem({
      id: 'b-3382',
      filename: '3382.pdf',
      suggestion: { action: 'attach', candidates: [{ entryKind: 'RECEIVED', entryId: 'pay-1' }] },
      fields: { number: '3382', docType: 'INVOICE_RECEIPT', dueDate: null },
    }),
    invoiceItem({ id: 'c-3383', filename: '3383.pdf', suggestion: { action: 'add', candidates: [] }, fields: { number: '3383', billedToName: 'Sahar Bakery' } }),
    walkIn('w-1', '2026-12-03', '12000'),
    walkIn('w-2', '2026-12-03', '20050'),
    walkIn('w-3', '2026-12-03', '12500'),
    walkIn('z-1', '2026-12-02', '310000', { fields: { docType: 'DAILY_SUMMARY', number: 'Z-118' } }),
    invoiceItem({ id: 'd-3375', filename: '3375.pdf', suggestion: { action: 'duplicate', candidates: [{ entryKind: 'OWED', entryId: 'rcv-0' }] }, fields: { number: '3375' } }),
    invoiceItem({
      id: 'e-bill',
      filename: 'bezeq.pdf',
      billToYou: true,
      suggestion: { action: 'move_to_receipts', candidates: [] },
      issuer: { name: 'Bezeq', registrationNo: '520031931' },
      fields: { number: 'B-77', docType: 'TAX_INVOICE' },
    }),
  ];
  return { items, dailyGroups: [dailyGroup('2026-12-03', 3, '44550'), dailyGroup('2026-12-02', 1, '310000')] };
}
