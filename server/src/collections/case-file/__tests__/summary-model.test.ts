import { describe, expect, it } from 'vitest';
import type { CustomerRecord, CustomerReminderLogRecord, ReceivableRecord } from '../../../repositories/ports.js';
import type { CaseView } from '../../case.js';
import { fill } from '../labels.js';
import { caseSummaryModel } from '../summary-model.js';
import { safeEntryName } from '../zip.js';

/** MUT-2333: the case summary's view data, pure: labels per language, direction, the one currency, no message text. */
const customer = { id: 'c', name: 'Acme Digital Ltd.', taxId: '514000000', address: 'Haifa' } as unknown as CustomerRecord;
const receivable = (id: string, dueDate: string) => ({ id, dueDate }) as unknown as ReceivableRecord;
const overdue = [
  { receivable: receivable('r1', '2026-08-01'), outstandingMinor: 118_000n, daysLate: 97, document: { id: 'd1', docType: 'TAX_INVOICE' as const, number: 1042 } },
  { receivable: receivable('r2', '2026-09-01'), outstandingMinor: 5_000n, daysLate: 66, document: null },
];
const row = (at: string, over: Partial<CustomerReminderLogRecord> = {}): CustomerReminderLogRecord => ({ id: at, organizationId: 'o', customerId: 'c', currency: 'ILS', receivableIds: [], channel: 'WHATSAPP', messageLanguage: 'ar', remindedAt: new Date(at), remindedByUserId: 'u', sequenceId: null, stage: null, registered: null, ...over });
const file: CaseView = { available: true, ready: true, daysOverdue: 97, attempts: 2, checklist: [{ item: 'agreement', state: 'missing', source: null }, { item: 'service_proof', state: 'met', source: 'document' }, { item: 'attempts', state: 'missing', source: null }, { item: 'prelegal', state: 'missing', source: null }], dismissedUntil: null, actedAt: null, lastExportedAt: null, smallClaimsCeilingMinor: 3_990_000n };
const model = (language: 'ar' | 'en' | 'he') =>
  caseSummaryModel({ language, currency: 'ILS', organizationName: 'Barmajiyat', timezone: 'Asia/Jerusalem', issuer: null, customer, overdue, log: [row('2026-10-01T21:30:00Z', { sequenceId: 's', stage: 'friendly' }), row('2026-10-05T10:00:00Z', { channel: 'LETTER', registered: true })], file, printedAt: new Date('2026-11-06T09:00:00Z') });

describe('caseSummaryModel (MUT-2333)', () => {
  it('lists the debt in the one currency with its total, the contact log by the profile’s day, the checklist and the facts', () => {
    const m = model('en');
    expect(m).toMatchObject({ rtl: false, currency: 'ILS', total: '₪1,230.00', business: { name: 'Barmajiyat' }, customer: { name: 'Acme Digital Ltd.', idLine: '514000000' }, printed: '06/11/2026 11:00' });
    expect(m.debt).toEqual([
      { document: expect.stringContaining('1042'), due: '01/08/2026', daysLate: '97', outstanding: '₪1,180.00' },
      { document: 'No document', due: '01/09/2026', daysLate: '66', outstanding: '₪50.00' },
    ]);
    expect(m.timeline).toEqual([
      { date: '02/10/2026', how: 'WhatsApp', step: 'Friendly reminder' },
      { date: '05/10/2026', how: 'Registered letter', step: '' },
    ]);
    expect(m.checklist.map((c) => [c.item, c.state])).toEqual([['Signed agreement with the price', 'Missing'], ['Proof of service or delivery', 'Yes'], ['Contact attempts', 'Missing'], ['Pre-legal notice', 'Missing']]);
    expect(m.facts.map((f) => f.value)).toEqual(['97', '2', '₪39,900.00']);
  });

  it('reads right to left in Arabic and Hebrew, with their own words', () => {
    expect(model('ar')).toMatchObject({ rtl: true, labels: { title: 'ملف التحصيل' }, total: '1,230.00 ₪' });
    expect(model('he')).toMatchObject({ rtl: true, labels: { title: 'תיק גבייה' } });
    expect(model('he').timeline[1]!.how).toBe('דואר רשום');
  });

  it('fills a template and names a ZIP entry without what a person typed', () => {
    expect(fill('{first} owes {amount} by {deadline}; {unknown}', { first: 'Acme', amount: '₪1.00', deadline: '6 December 2026' })).toBe('Acme owes ₪1.00 by 6 December 2026; {unknown}');
    expect(safeEntryName('evidence', 0, 'agreement', 'عقد موقّع (نهائي).PDF')).toBe('evidence/01-agreement.pdf');
    expect(safeEntryName('evidence', 11, 'other', 'no-extension')).toBe('evidence/12-other.bin');
  });
});
