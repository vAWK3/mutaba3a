import type { Currency } from '../../lib/utils';

/**
 * Static, illustrative data for the landing page's product mock-ups.
 * Never read from or written to the visitor's database. Names are i18n keys so
 * the mock-ups read naturally in both languages; dates are fixed so the page
 * renders the same for every visitor.
 */

export type SampleStatus = 'paid' | 'unpaid' | 'overdue';

export interface SampleWorkRow {
  id: string;
  date: string;
  titleKey: string;
  amountMinor: number;
  currency: Currency;
  status: SampleStatus;
  daysOverdue?: number;
}

export interface SampleOwed {
  currency: Currency;
  owedMinor: number;
  overdueMinor: number;
  oldestOverdueDays?: number;
}

export interface SampleClient {
  id: string;
  nameKey: string;
  owed: SampleOwed[];
}

/** The hero's Clients list: ranked by what each client owes, most first. */
export const SAMPLE_CLIENTS: SampleClient[] = [
  {
    id: 'c1',
    nameKey: 'landing.sample.clientName',
    owed: [{ currency: 'ILS', owedMinor: 1853441, overdueMinor: 1498441, oldestOverdueDays: 227 }],
  },
  {
    id: 'c2',
    nameKey: 'landing.sample.client2',
    owed: [
      { currency: 'USD', owedMinor: 90000, overdueMinor: 0 },
      { currency: 'ILS', owedMinor: 1425000, overdueMinor: 1425000, oldestOverdueDays: 3 },
    ],
  },
  {
    id: 'c3',
    nameKey: 'landing.sample.client3',
    owed: [{ currency: 'ILS', owedMinor: 1405000, overdueMinor: 1405000, oldestOverdueDays: 158 }],
  },
];

/** Currencies in the order the app's Owed now strip shows them. */
const CURRENCY_ORDER: Currency[] = ['USD', 'ILS', 'EUR'];

/** Owed now per currency, summed from the rows so the mock-up always adds up. */
export function sampleOwedTotals(clients: SampleClient[]): SampleOwed[] {
  return CURRENCY_ORDER.map((currency) => {
    const rows = clients.flatMap((client) => client.owed).filter((o) => o.currency === currency);
    return {
      currency,
      owedMinor: rows.reduce((sum, o) => sum + o.owedMinor, 0),
      overdueMinor: rows.reduce((sum, o) => sum + o.overdueMinor, 0),
    };
  }).filter((total) => total.owedMinor > 0);
}

/** The client whose page the first chapter shows: the top of the list. */
const FIRST = SAMPLE_CLIENTS[0];
export const SAMPLE_CLIENT = {
  nameKey: FIRST.nameKey,
  currency: FIRST.owed[0].currency,
  owedMinor: FIRST.owed[0].owedMinor,
  overdueMinor: FIRST.owed[0].overdueMinor,
};

export const SAMPLE_WORK: SampleWorkRow[] = [
  {
    id: 'w1',
    date: '2026-09-24',
    titleKey: 'landing.sample.work1',
    amountMinor: 120000,
    currency: 'ILS',
    status: 'paid',
  },
  {
    id: 'w2',
    date: '2026-09-13',
    titleKey: 'landing.sample.work2',
    amountMinor: 355000,
    currency: 'ILS',
    status: 'unpaid',
  },
  {
    id: 'w3',
    date: '2026-08-24',
    titleKey: 'landing.sample.work3',
    amountMinor: 935000,
    currency: 'ILS',
    status: 'overdue',
    daysOverdue: 34,
  },
];

/** The entry the payment mock-up is recording. */
export const SAMPLE_PAYMENT = {
  titleKey: 'landing.sample.work2',
  remainingMinor: 355000,
  currency: 'ILS' as Currency,
};

export const SAMPLE_BUSINESSES = [
  { id: 'b1', nameKey: 'landing.sample.business1', initial: 'D', initialAr: 'ا', hue: 262 },
  { id: 'b2', nameKey: 'landing.sample.business2', initial: 'T', initialAr: 'ح', hue: 199 },
  { id: 'b3', nameKey: 'landing.sample.business3', initial: 'C', initialAr: 'م', hue: 152 },
] as const;

/** The receipt chapter's scan result: what reading a photo fills in, each field ticked once read. */
export const SAMPLE_RECEIPT = {
  vendorKey: 'landing.sample.vendor',
  date: '2026-11-18',
  amountMinor: 48650,
  currency: 'ILS' as Currency,
};

/** The invoices chapter's document. VAT is derived from the net so the lines always add up. */
const INVOICE_NET_MINOR = 325000;
const INVOICE_VAT_PERCENT = 18;
export const SAMPLE_INVOICE = {
  number: '1043',
  clientKey: 'landing.sample.clientName',
  lineKey: 'landing.sample.work1',
  issued: '2026-11-22',
  due: '2026-12-22',
  netMinor: INVOICE_NET_MINOR,
  vatMinor: (INVOICE_NET_MINOR * INVOICE_VAT_PERCENT) / 100,
  totalMinor: INVOICE_NET_MINOR + (INVOICE_NET_MINOR * INVOICE_VAT_PERCENT) / 100,
  currency: 'ILS' as Currency,
};

/** The Soon strip's supplier bills: what we owe, one late, one due soon. */
export const SAMPLE_BILLS = [
  { id: 'bill1', nameKey: 'landing.sample.supplier1', amountMinor: 120000, currency: 'ILS' as Currency, statusKey: 'landing.mock.bills.late', status: 'overdue' as const },
  { id: 'bill2', nameKey: 'landing.sample.supplier2', amountMinor: 86000, currency: 'USD' as Currency, statusKey: 'landing.mock.bills.dueSoon', status: 'unpaid' as const },
];

/** The Soon strip's card statement: lines read into entries. */
export const SAMPLE_STATEMENT_PERIOD = { from: '2026-11-01', to: '2026-11-30' };
export const SAMPLE_IMPORT_LINES = [
  { id: 'imp1', date: '2026-11-12', nameKey: 'landing.sample.fuel', amountMinor: 31000, currency: 'ILS' as Currency },
  { id: 'imp2', date: '2026-11-14', nameKey: 'landing.sample.hosting', amountMinor: 2400, currency: 'USD' as Currency },
  { id: 'imp3', date: '2026-11-18', nameKey: 'landing.sample.vendor', amountMinor: 48650, currency: 'ILS' as Currency },
];

/** The Soon strip's client statement. Each balance is the running sum, so a row never contradicts the one above. */
const STATEMENT_MOVEMENTS = [
  { id: 'st1', date: '2026-10-03', nameKey: 'landing.sample.work1', deltaMinor: 320000 },
  { id: 'st2', date: '2026-10-18', nameKey: 'landing.sample.work3', deltaMinor: 160000 },
  { id: 'st3', date: '2026-11-02', nameKey: 'landing.sample.work2', deltaMinor: -240000 },
];
export const SAMPLE_CLIENT_STATEMENT = STATEMENT_MOVEMENTS.map((movement, index) => ({
  ...movement,
  currency: 'ILS' as Currency,
  balanceMinor: STATEMENT_MOVEMENTS.slice(0, index + 1).reduce((sum, row) => sum + row.deltaMinor, 0),
}));
