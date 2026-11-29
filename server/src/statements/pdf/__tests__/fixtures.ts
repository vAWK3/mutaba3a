import type { CustomerRecord, IssuerDetailsRecord } from '../../../repositories/ports.js';
import type { StatementLine, StatementPage, StatementView } from '../../build.js';
import type { StatementLineTags } from '../../tags.js';
import type { StatementPdfInput } from '../model.js';

/**
 * MUT-665: the P1 dataset (the wireframes' and the QA fixture's): Horizon Ltd owes Nour Design Studio 4,500 ₪.
 * Phase 1 3,400, paid 1,400; phase 2 6,000, paid 2,000; a 500 credit note; a 1,000 cheque with no receipt yet.
 */

type LineSeed = Partial<StatementLine> & Pick<StatementLine, 'id' | 'kind' | 'date' | 'debitMinor' | 'creditMinor' | 'runningMinor'>;

export function line(seed: LineSeed): StatementLine {
  return {
    projectId: null,
    number: null,
    receivableId: null,
    paymentId: null,
    receivable: null,
    origin: null,
    outstandingMinor: null,
    status: null,
    daysOverdue: null,
    credit: null,
    payment: null,
    refund: null,
    unallocatedMinor: null,
    allocatedMinor: null,
    ...seed,
  } as StatementLine;
}

const receivable = (id: string, title: string, dueDate: string) => ({ id, title, dueDate }) as unknown as NonNullable<StatementLine['receivable']>;
const payment = (id: string, method: 'BANK' | 'CASH', reference: string | null) => ({ id, method, reference, receiptNumber: null }) as unknown as NonNullable<StatementLine['payment']>;
const credit = (id: string, reason: string) => ({ id, reason }) as unknown as NonNullable<StatementLine['credit']>;

export const P1_LINES: StatementLine[] = [
  line({ id: 'l1', kind: 'CHARGE', date: '2026-10-02', number: 'O-118', receivableId: 'r1', receivable: receivable('r1', 'Website · phase 1', '2026-11-01'), debitMinor: 340000n, creditMinor: 0n, runningMinor: 340000n }),
  line({ id: 'l2', kind: 'PAYMENT', date: '2026-10-20', number: 'P-342', paymentId: 'p1', payment: payment('p1', 'BANK', null), debitMinor: 0n, creditMinor: 140000n, runningMinor: 200000n }),
  line({ id: 'l3', kind: 'CHARGE', date: '2026-11-01', number: 'O-131', receivableId: 'r2', receivable: receivable('r2', 'Phase 2', '2026-12-01'), debitMinor: 600000n, creditMinor: 0n, runningMinor: 800000n }),
  line({ id: 'l4', kind: 'PAYMENT', date: '2026-11-05', number: 'P-355', paymentId: 'p2', payment: payment('p2', 'BANK', null), debitMinor: 0n, creditMinor: 200000n, runningMinor: 600000n }),
  line({ id: 'l5', kind: 'CREDIT', date: '2026-11-12', number: 'C-3', credit: credit('c1', 'Phase 1 discount'), debitMinor: 0n, creditMinor: 50000n, runningMinor: 550000n }),
  line({ id: 'l6', kind: 'PAYMENT', date: '2026-11-22', number: 'P-371', paymentId: 'p3', payment: payment('p3', 'BANK', 'cheque 004512'), debitMinor: 0n, creditMinor: 100000n, runningMinor: 450000n }),
];

export const P1_TAGS = new Map<string, StatementLineTags>([
  ['l1', { documents: [{ id: 'd1', source: 'ISSUED', docType: 'TAX_INVOICE', number: '1031' }], due: null }],
  ['l2', { documents: [{ id: 'd2', source: 'ISSUED', docType: 'RECEIPT', number: '2205' }], due: null }],
  ['l3', { documents: [{ id: 'd3', source: 'ISSUED', docType: 'TAX_INVOICE', number: '1044' }], due: null }],
  ['l4', { documents: [{ id: 'd4', source: 'ISSUED', docType: 'RECEIPT', number: '2210' }], due: null }],
  ['l5', { documents: [{ id: 'd5', source: 'ISSUED', docType: 'CREDIT_NOTE', number: '3' }], due: null }],
  ['l6', { documents: [], due: 'RECEIPT' }],
]);

export function page(lines: StatementLine[] = P1_LINES, openingMinor = 0n): StatementPage {
  const debitMinor = lines.reduce((s, l) => s + l.debitMinor, 0n);
  const creditMinor = lines.reduce((s, l) => s + l.creditMinor, 0n);
  return { openingMinor, totals: { debitMinor, creditMinor }, closingMinor: openingMinor + debitMinor - creditMinor, lines, nextCursor: null };
}

/** A long statement: `n` alternating charges and payments, for pagination. */
export function longLines(n: number): StatementLine[] {
  let running = 0n;
  return Array.from({ length: n }, (_, i) => {
    const charge = i % 2 === 0;
    const amount = charge ? 100000n : 40000n;
    running += charge ? amount : -amount;
    const day = String((i % 28) + 1).padStart(2, '0');
    return charge
      ? line({ id: `x${i}`, kind: 'CHARGE', date: `2026-0${1 + Math.floor(i / 28)}-${day}`, number: `O-${i}`, receivableId: `r${i}`, receivable: receivable(`r${i}`, `Monthly work ${i}`, '2026-12-31'), debitMinor: amount, creditMinor: 0n, runningMinor: running })
      : line({ id: `x${i}`, kind: 'PAYMENT', date: `2026-0${1 + Math.floor(i / 28)}-${day}`, number: `P-${i}`, paymentId: `p${i}`, payment: payment(`p${i}`, 'CASH', null), debitMinor: 0n, creditMinor: amount, runningMinor: running });
  });
}

export const VIEW: StatementView = { asOf: '2026-11-30', timezone: 'Asia/Jerusalem', from: '2026-10-01', to: '2026-11-30', projectId: null };

export const CUSTOMER = { id: 'cus1', name: 'Horizon Ltd', taxId: '514392817', address: '40 Herzl St, Haifa' } as unknown as CustomerRecord;

export const ISSUER = {
  organizationId: 'org1',
  legalName: 'Nour Design Studio',
  vatId: '301234567',
  vatIdScheme: 'IL_TAX_ID',
  country: 'IL',
  dealerType: 'LICENSED',
  address: '12 HaKarmel St',
  city: 'Haifa',
  phone: '04-8123456',
  email: 'studio@nour.co.il',
  website: null,
  ink: 'BLACK',
} as unknown as IssuerDetailsRecord;

export function input(overrides: Partial<StatementPdfInput> = {}): StatementPdfInput {
  return {
    layout: 'CLIENT',
    language: 'en',
    currency: 'ILS',
    view: VIEW,
    page: page(),
    tags: P1_TAGS,
    customer: CUSTOMER,
    organizationName: 'Nour Studio',
    issuer: ISSUER,
    logo: null,
    note: 'Please let us know within 14 days of any remark.',
    qrUrl: null,
    printedAt: new Date('2026-11-30T12:20:00Z'),
    ...overrides,
  };
}
