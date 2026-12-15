import { describe, expect, it } from 'vitest';
import type { DueItem } from '../../issuing/documents-due.js';
import type { ExternalInvoiceRecord, IssuedDocumentRecord } from '../../repositories/ports.js';
import type { StatementLine } from '../build.js';
import { statementTags } from '../tags.js';

const charge = { id: 'r1', kind: 'CHARGE', receivableId: 'r1', paymentId: null, payment: null, credit: null } as unknown as StatementLine;
const payment = { id: 'p1', kind: 'PAYMENT', receivableId: null, paymentId: 'p1', payment: { receiptNumber: 'R-77' }, credit: null } as unknown as StatementLine;
const credit = { id: 'c1', kind: 'CREDIT', receivableId: 'r1', paymentId: null, payment: null, credit: { id: 'c1' } } as unknown as StatementLine;
const reversal = { id: 'p1:reversal', kind: 'PAYMENT_REVERSAL', paymentId: 'p1' } as unknown as StatementLine;
const doc = (o: Partial<IssuedDocumentRecord>) => ({ receivableId: null, paymentId: null, creditId: null, ...o }) as IssuedDocumentRecord;
const due = (kind: DueItem['kind'], entryKind: 'receivable' | 'payment', id: string) => ({ kind, entry: { kind: entryKind, id, number: 'x' } }) as DueItem;

describe('statementTags (MUT-664)', () => {
  it('puts each document on its line and the due document beside it', () => {
    const tags = statementTags([charge, payment, credit, reversal], {
      issued: [doc({ id: 'd305', docType: 'TAX_INVOICE', number: 1044, receivableId: 'r1' }), doc({ id: 'd330', docType: 'CREDIT_NOTE', number: 3, receivableId: 'r1', creditId: 'c1' }), doc({ id: 'd400', docType: 'RECEIPT', number: 2210, paymentId: 'p1' })],
      external: [{ entryKind: 'OWED', entryId: 'r1', number: 'EXT-9', removedAt: null } as ExternalInvoiceRecord, { entryKind: 'OWED', entryId: 'r1', number: 'GONE', removedAt: new Date() } as ExternalInvoiceRecord],
      due: [due('RECEIPT', 'payment', 'p1')],
    });
    expect(tags.get('r1')).toEqual({ documents: [{ id: 'd305', source: 'ISSUED', docType: 'TAX_INVOICE', number: '1044' }, { id: null, source: 'EXTERNAL', docType: 'TAX_INVOICE', number: 'EXT-9' }], due: null });
    expect(tags.get('p1')).toEqual({ documents: [{ id: 'd400', source: 'ISSUED', docType: 'RECEIPT', number: '2210' }, { id: null, source: 'EXTERNAL', docType: 'RECEIPT', number: 'R-77' }], due: 'RECEIPT' });
    expect(tags.get('c1')!.documents.map((d) => d.number)).toEqual(['3']);
    expect(tags.get('p1:reversal')).toEqual({ documents: [], due: null });
  });

  it('MUT-507: a document issued elsewhere is tagged by its own type, and a paid Owed shows its number once', () => {
    const ext = (o: Partial<ExternalInvoiceRecord>) => ({ removedAt: null, part: false, docType: null, ...o }) as ExternalInvoiceRecord;
    const plainPayment = { ...payment, payment: { receiptNumber: null } } as unknown as StatementLine;
    const tags = statementTags([charge, plainPayment], {
      issued: [],
      external: [
        // An invoice-receipt approved as a paid Owed: one file, two links.
        ext({ entryKind: 'OWED', entryId: 'r1', attachmentId: 'a1', number: 'IR-5', docType: 'INVOICE_RECEIPT' }),
        ext({ entryKind: 'RECEIVED', entryId: 'p1', attachmentId: 'a1', number: 'IR-5', docType: 'INVOICE_RECEIPT' }),
      ],
      due: [],
    });
    expect(tags.get('r1')!.documents).toEqual([]);
    expect(tags.get('p1')!.documents).toEqual([{ id: null, source: 'EXTERNAL', docType: 'TAX_INVOICE_RECEIPT', number: 'IR-5' }]);

    const receipts = statementTags([charge, plainPayment], {
      issued: [],
      external: [
        ext({ entryKind: 'OWED', entryId: 'r1', attachmentId: 'a2', number: 'TI-1', docType: 'TAX_INVOICE' }),
        ext({ entryKind: 'RECEIVED', entryId: 'p1', attachmentId: 'a3', number: 'R-1', docType: 'RECEIPT' }),
        ext({ entryKind: 'RECEIVED', entryId: 'p1', attachmentId: 'a4', number: 'Z-3', docType: 'DAILY_SUMMARY', part: true }),
        // A link from before MUT-507 (no docType): by entry kind, as before.
        ext({ entryKind: 'RECEIVED', entryId: 'p1', attachmentId: 'a5', number: 'OLD-1' }),
      ],
      due: [],
    });
    expect(receipts.get('r1')!.documents).toEqual([{ id: null, source: 'EXTERNAL', docType: 'TAX_INVOICE', number: 'TI-1' }]);
    expect(receipts.get('p1')!.documents.map((d) => [d.docType, d.number])).toEqual([['RECEIPT', 'R-1'], ['RECEIPT', 'Z-3'], ['TAX_INVOICE_RECEIPT', 'OLD-1']]);
  });

  it('an Owed with nothing issued shows what it is due', () => {
    expect(statementTags([charge], { issued: [], external: [], due: [due('TAX_INVOICE', 'receivable', 'r1')] }).get('r1')).toEqual({ documents: [], due: 'TAX_INVOICE' });
  });
});

describe('MUT-1975 (N2): a document issued from a quote names it on the card', () => {
  it('each share’s document carries the quote and its percent; other documents carry nothing', () => {
    const tags = statementTags([charge, payment], {
      issued: [doc({ id: 'pr', docType: 'PAYMENT_REQUEST', number: 13, receivableId: 'r1' }), doc({ id: 'd400', docType: 'RECEIPT', number: 2210, paymentId: 'p1' })],
      external: [],
      due: [],
      fromQuotes: new Map([['pr', { id: 'q7', number: 'QT-0007', percent: '50' }]]),
    });
    expect(tags.get('r1')!.documents).toEqual([{ id: 'pr', source: 'ISSUED', docType: 'PAYMENT_REQUEST', number: '13', fromQuote: { id: 'q7', number: 'QT-0007', percent: '50' } }]);
    expect(tags.get('p1')!.documents[0]).not.toHaveProperty('fromQuote');
  });
});
