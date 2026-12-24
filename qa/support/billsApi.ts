/**
 * MUT-309 (MUT-308's routes, ADR-360): vendor bills in the in-memory portal API, answering the way the server does:
 * `/v1/bills*`, `/v1/bill-payments*` and `/v1/summaries/payables`. A payment posts one expense per allocation (with
 * `postedBy`) into the fake's expenses; a reversal removes them and the bill owes the money again; a bill made from a
 * To-review receipt files it (`billId`, FILED). Money is minor units in the currency's digits.
 */

type Json = Record<string, unknown>;
type Answer = { status: number; contentType?: string; body: string };

export interface StubBill {
  id: string;
  vendorId: string;
  vendor: string;
  currency: string;
  amount: string;
  vat: { treatment: string; rateBasisPoints: number; net: string; vat: string; gross: string } | null;
  issueDate: string;
  dueDate: string;
  title: string | null;
  reference: string | null;
  notes: string | null;
  categoryId: string | null;
  receiptIds: string[];
  version: number;
  /** What POSTED payments paid; kept by the fake. */
  paidMinor?: number;
  /** MUT-2029/2070: the server's `backing` (state, documents, vatDeductible), passed through as seeded. */
  backing?: { state: 'TO_PAY' | 'PARTLY_PAID' | 'PAID'; documents: Array<{ receiptId: string; kind: string | null }>; vatDeductible: boolean };
}

interface StubBillPayment {
  id: string;
  number: string;
  vendorId: string;
  currency: string;
  amount: string;
  paidOn: string;
  method: 'BANK' | 'CASH' | 'CARD' | 'CHEQUE';
  reference: string | null;
  notes: string | null;
  status: 'POSTED' | 'REVERSED';
  reversedAt: string | null;
  reversalReason: string | null;
  allocations: Array<{ id: string; billId: string; amount: string; vat: string | null; postedExpenseId: string }>;
}

/** What the bills fake needs from the rest of the fake server. */
export interface BillsHost {
  today: string;
  /** Adds a posted expense to Spent and returns its id. */
  postExpense: (expense: { amount: string; currency: string; occurredOn: string; vendor: string; title: string | null; categoryId: string | null; vat: string | null; billId: string; billPaymentId: string }) => string;
  removeExpense: (expenseId: string) => void;
  /** Files a To-review receipt to a bill; false when there is no such ready, unfiled receipt. */
  fileReceipt: (receiptId: string, billId: string) => 'ok' | 'filed' | 'missing';
  freeReceipts: (billId: string) => void;
  receiptsOf: (billId: string) => unknown[];
  /** MUT-1424: a cheque paid with, saved with a payment of the bill; and the cheque a payment was paid with. */
  chequeIssued?: (cheque: Json, paid: { amount: string; currency: string; vendor: string; billPaymentId: string; billId: string }) => void;
  chequeOf?: (billPaymentId: string) => unknown;
}

const exponent = (currency: string) => (currency === 'JOD' ? 3 : 2);
const minorOf = (amount: string, currency: string) => Math.round(Number(amount.replace(/,/g, '')) * 10 ** exponent(currency));
const decimalOf = (minor: number, currency: string) => (minor / 10 ** exponent(currency)).toFixed(exponent(currency));
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function json(body: unknown, status = 200): Answer {
  return { status, contentType: 'application/json', body: JSON.stringify(body) };
}
const notFound = () => json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
const conflict = (reason: string, details: Json = {}) => json({ error: { code: 'CONFLICT', message: reason, details: { reason, ...details } } }, 409);
const invalid = (reason: string, details: Json = {}) => json({ error: { code: 'VALIDATION_FAILED', message: reason, details: { reason, ...details } } }, 422);

/** A bill fixture: ₪1,170 with 17 % VAT inside, due in `dueIn` days from `today`. */
export function stubBill(n: number, today: string, over: Partial<StubBill> & { dueIn?: number } = {}): StubBill {
  const { dueIn = 30, ...rest } = over;
  return {
    id: `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    vendorId: `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    vendor: 'Al-Quds Office Supplies',
    currency: 'ILS',
    amount: '1170.00',
    vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '1000.00', vat: '170.00', gross: '1170.00' },
    issueDate: addDays(today, dueIn - 30),
    dueDate: addDays(today, dueIn),
    title: null,
    reference: null,
    notes: null,
    categoryId: null,
    receiptIds: [],
    version: 1,
    ...rest,
  };
}

export class FakeBills {
  private readonly bills: StubBill[];
  private readonly payments: StubBillPayment[] = [];
  private serial = 0;
  private lastQuery: URLSearchParams | null = null;

  constructor(seed: StubBill[], private readonly host: BillsHost) {
    this.bills = seed.map((b) => ({ ...b, paidMinor: b.paidMinor ?? 0 }));
  }

  /** The fake's answer, or undefined when the path isn't a bills path. */
  answer(method: string, path: string, query: URLSearchParams, body: unknown, ifMatch: string | undefined): Answer | undefined {
    const [, resource, id, sub] = path.split('/').filter(Boolean);
    if (resource === 'summaries' && id === 'payables' && method === 'GET') return json(this.payables());
    if (resource === 'bills') return this.billAnswer(method, id, query, body as Json | null, ifMatch);
    if (resource === 'bill-payments') {
      this.lastQuery = query;
      return this.paymentAnswer(method, id, sub, body as Json | null);
    }
    return undefined;
  }

  /** MUT-1468: make-bill, the expense's vendor, amount, currency, VAT and title become a bill dated the expense's day. */
  makeBill(expense: { id: string; vendor: string | null; amount: string; currency: string; occurredOn: string; title: string | null; categoryId: string | null; vat: { treatment: string; rateBasisPoints: number } | null }, dueDate: string): Answer {
    if (!expense.vendor) return invalid('VENDOR_REQUIRED');
    if (dueDate < expense.occurredOn) return invalid('DUE_BEFORE_ISSUE');
    const n = ++this.serial + 100;
    const made: StubBill = {
      ...stubBill(n, this.host.today),
      vendor: expense.vendor,
      currency: expense.currency,
      amount: expense.amount,
      vat: this.split(expense.amount, expense.currency, expense.vat),
      issueDate: expense.occurredOn,
      dueDate,
      title: expense.title,
      categoryId: expense.categoryId,
    };
    this.bills.push(made);
    this.host.removeExpense(expense.id);
    return json(this.view(made), 201);
  }

  private view(b: StubBill) {
    const gross = minorOf(b.amount, b.currency);
    const paid = b.paidMinor ?? 0;
    const settled = paid >= gross;
    const late = days(b.dueDate, this.host.today);
    return {
      id: b.id,
      vendorId: b.vendorId,
      vendor: b.vendor,
      currency: b.currency,
      amount: b.amount,
      vat: b.vat,
      issueDate: b.issueDate,
      dueDate: b.dueDate,
      status: settled ? 'SETTLED' : 'OPEN',
      paymentState: settled ? 'SETTLED' : paid > 0 ? 'PARTIAL' : 'UNPAID',
      paid: decimalOf(paid, b.currency),
      outstanding: decimalOf(gross - paid, b.currency),
      overdue: !settled && late > 0,
      daysOverdue: settled ? 0 : Math.max(0, late),
      title: b.title,
      reference: b.reference,
      notes: b.notes,
      categoryId: b.categoryId,
      receiptIds: b.receiptIds,
      createdByUserId: null,
      version: b.version,
      createdAt: '2026-11-01T09:00:00Z',
      updatedAt: '2026-11-01T09:00:00Z',
      ...(b.backing ? { backing: b.backing } : {}),
    };
  }

  private detail(b: StubBill) {
    const payments = this.payments
      .flatMap((p) => p.allocations.filter((a) => a.billId === b.id).map((a) => ({ billPaymentId: p.id, number: p.number, paidOn: p.paidOn, method: p.method, status: p.status, amount: a.amount, vat: a.vat, postedExpenseId: p.status === 'POSTED' ? a.postedExpenseId : null })))
      .reverse();
    return { ...this.view(b), payments, receipts: this.host.receiptsOf(b.id) };
  }

  private billAnswer(method: string, id: string | undefined, query: URLSearchParams, body: Json | null, ifMatch: string | undefined): Answer {
    if (!id && method === 'GET') {
      const q = (key: string) => query.get(key) ?? undefined;
      const rows = this.bills
        .map((b) => this.view(b))
        .filter((b) => !q('status') || b.status === q('status'))
        .filter((b) => !q('currency') || b.currency === q('currency'))
        .filter((b) => q('overdue') !== 'true' || b.overdue)
        // MUT-2539: the words and the supplier or category Expenses is narrowed to
        .filter((b) => !q('q') || `${b.vendor} ${b.reference ?? ''} ${b.title ?? ''}`.toLowerCase().includes(q('q')!.toLowerCase()))
        .filter((b) => (!q('vendorId') || b.vendorId === q('vendorId')) && (!q('categoryId') || b.categoryId === q('categoryId')))
        .filter((b) => !q('dueOnOrBefore') || b.dueDate <= q('dueOnOrBefore')!)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      return json({ items: rows, nextCursor: null });
    }
    if (!id && method === 'POST') return this.create(body ?? {});
    const found = this.bills.find((b) => b.id === id);
    if (!found) return notFound();
    if (method === 'GET') return json(this.detail(found));
    if (method === 'DELETE') {
      if ((found.paidMinor ?? 0) > 0) return conflict('BILL_HAS_PAYMENTS');
      this.bills.splice(this.bills.indexOf(found), 1);
      this.host.freeReceipts(found.id);
      return { status: 204, body: '' };
    }
    if (method === 'PATCH') {
      if (ifMatch !== String(found.version)) return conflict('VERSION_MISMATCH');
      const change = body ?? {};
      const money = ['vendor', 'currency', 'amount', 'vat', 'issueDate'].some((key) => key in change);
      if (money && (found.paidMinor ?? 0) > 0) return conflict('BILL_HAS_PAYMENTS');
      const next = { ...found, ...change, version: found.version + 1 } as StubBill;
      if (next.dueDate < next.issueDate) return invalid('DUE_BEFORE_ISSUE');
      if ('vat' in change) next.vat = this.split(next.amount, next.currency, change.vat as StubBill['vat'] | null);
      this.bills[this.bills.indexOf(found)] = next;
      return json(this.view(next));
    }
    return notFound();
  }

  private create(b: Json): Answer {
    const vendor = String(b.vendor ?? '').trim();
    if (!vendor) return invalid('VENDOR_REQUIRED');
    if (String(b.dueDate) < String(b.issueDate)) return invalid('DUE_BEFORE_ISSUE');
    const n = ++this.serial + 100;
    const made: StubBill = {
      ...stubBill(n, this.host.today),
      vendor,
      currency: String(b.currency),
      amount: String(b.amount),
      vat: this.split(String(b.amount), String(b.currency), (b.vat as StubBill['vat'] | undefined) ?? null),
      issueDate: String(b.issueDate),
      dueDate: String(b.dueDate),
      title: (b.title as string | undefined) ?? null,
      reference: (b.reference as string | undefined) ?? null,
      notes: (b.notes as string | undefined) ?? null,
      categoryId: (b.categoryId as string | undefined) ?? null,
      receiptIds: [],
      paidMinor: 0,
    };
    const receiptId = b.receiptId as string | undefined;
    if (receiptId) {
      const filed = this.host.fileReceipt(receiptId, made.id);
      if (filed === 'missing') return notFound();
      if (filed === 'filed') return conflict('RECEIPT_ALREADY_FILED');
      made.receiptIds = [receiptId];
    }
    this.bills.push(made);
    return json(this.view(made), 201);
  }

  /** The VAT inside a gross (the server's VAT_INCLUSIVE split, half up); null records none. */
  private split(amount: string, currency: string, input: { treatment: string; rateBasisPoints: number } | null) {
    if (!input) return null;
    const gross = minorOf(amount, currency);
    const net = input.treatment === 'STANDARD_RATED' ? Math.round((gross * 10000) / (10000 + input.rateBasisPoints)) : gross;
    return { treatment: input.treatment, rateBasisPoints: input.rateBasisPoints, net: decimalOf(net, currency), vat: decimalOf(gross - net, currency), gross: decimalOf(gross, currency) };
  }

  private paymentAnswer(method: string, id: string | undefined, sub: string | undefined, body: Json | null): Answer {
    if (!id && method === 'POST') return this.pay(body ?? {});
    if (!id && method === 'GET') {
      const billId = this.lastQuery?.get('billId');
      const items = this.payments.filter((p) => !billId || p.allocations.some((a) => a.billId === billId)).reverse().map((p) => ({ ...p, paymentAccountId: null, version: 1, cheque: this.host.chequeOf?.(p.id) ?? null }));
      return json({ items, nextCursor: null });
    }
    const found = this.payments.find((p) => p.id === id);
    if (!found) return notFound();
    if (method === 'GET' && !sub) return json(found);
    if (method === 'POST' && sub === 'reverse') {
      if (found.status === 'REVERSED') return conflict('ALREADY_REVERSED');
      this.reversePayment(found.id, String(body?.reason ?? ''));
      return json(found);
    }
    return notFound();
  }

  /** MUT-1424: a returned cheque reverses its bill payment: the bill owes it again and its expenses go. */
  reversePayment(id: string, reason: string): void {
    const found = this.payments.find((p) => p.id === id);
    if (!found || found.status === 'REVERSED') return;
    found.status = 'REVERSED';
    found.reversedAt = new Date().toISOString();
    found.reversalReason = reason;
    for (const a of found.allocations) {
      const bill = this.bills.find((b) => b.id === a.billId);
      if (bill) bill.paidMinor = (bill.paidMinor ?? 0) - minorOf(a.amount, found.currency);
      this.host.removeExpense(a.postedExpenseId);
    }
  }

  /** MUT-1424: Undo of a return, the same day: the payment is posted again with its expenses. */
  restorePayment(id: string): void {
    const found = this.payments.find((p) => p.id === id);
    if (!found || found.status !== 'REVERSED') return;
    found.status = 'POSTED';
    found.reversedAt = null;
    found.reversalReason = null;
    for (const a of found.allocations) {
      const bill = this.bills.find((b) => b.id === a.billId);
      if (!bill) continue;
      bill.paidMinor = (bill.paidMinor ?? 0) + minorOf(a.amount, found.currency);
      a.postedExpenseId = this.host.postExpense({ amount: a.amount, currency: found.currency, occurredOn: found.paidOn, vendor: bill.vendor, title: bill.title, categoryId: bill.categoryId, vat: a.vat, billId: bill.id, billPaymentId: found.id });
    }
  }

  private pay(b: Json): Answer {
    const currency = String(b.currency);
    const allocations = (b.allocations as Array<{ billId: string; amount: string }> | undefined) ?? [];
    if (allocations.length === 0) return invalid('ALLOCATIONS_OR_VENDOR');
    if (String(b.paidOn) > this.host.today) return invalid('DATE_INVALID', { bound: 'future' });
    for (const a of allocations) {
      const bill = this.bills.find((x) => x.id === a.billId);
      if (!bill) return invalid('BILL_NOT_FOUND', { billId: a.billId });
      const left = minorOf(bill.amount, bill.currency) - (bill.paidMinor ?? 0);
      if (left <= 0) return invalid('BILL_NOT_OPEN', { billId: bill.id });
      if (minorOf(a.amount, currency) > left) return invalid('ALLOCATION_EXCEEDS_OUTSTANDING', { billId: bill.id, outstanding: decimalOf(left, currency) });
    }
    // MUT-1424 (MUT-1623 G2): `cheques[]` makes one payment per cheque, each with its own amount, in the order sent.
    const cheques = (b.cheques as Array<Json & { amount: string }> | undefined) ?? null;
    const parts = cheques ? cheques.map((c) => ({ amount: String(c.amount), cheque: c as Json })) : [{ amount: String(b.amount), cheque: null as Json | null }];
    if (cheques && cheques.reduce((s, c) => s + minorOf(String(c.amount), currency), 0) !== minorOf(String(b.amount), currency)) return invalid('CHEQUES_SUM_MISMATCH');
    const made: StubBillPayment[] = [];
    for (const part of parts) {
      const n = this.payments.length + 1;
      const payment: StubBillPayment = {
        id: `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        number: `BILLPAY-${String(b.paidOn).slice(0, 4)}-${String(n).padStart(4, '0')}`,
        vendorId: this.bills.find((x) => x.id === allocations[0]!.billId)!.vendorId,
        currency,
        amount: part.amount,
        paidOn: String(b.paidOn),
        method: (['CASH', 'CARD', 'CHEQUE'] as const).find((m) => m === b.method) ?? 'BANK',
        reference: (b.reference as string | undefined) ?? null,
        notes: null,
        status: 'POSTED',
        reversedAt: null,
        reversalReason: null,
        allocations: [],
      };
      // One bill per payment from the portal; with more, the first takes what it can and the rest go on.
      const shares = cheques ? [{ billId: allocations[0]!.billId, amount: part.amount }] : allocations;
      for (const a of shares) {
        const bill = this.bills.find((x) => x.id === a.billId)!;
        const share = this.vatShare(bill, minorOf(a.amount, currency));
        bill.paidMinor = (bill.paidMinor ?? 0) + minorOf(a.amount, currency);
        const expenseId = this.host.postExpense({ amount: a.amount, currency, occurredOn: payment.paidOn, vendor: bill.vendor, title: bill.title, categoryId: bill.categoryId, vat: share, billId: bill.id, billPaymentId: payment.id });
        payment.allocations.push({ id: `${payment.id}-${a.billId}`, billId: a.billId, amount: a.amount, vat: share, postedExpenseId: expenseId });
      }
      this.payments.push(payment);
      made.push(payment);
      if (part.cheque) this.host.chequeIssued?.(part.cheque, { amount: part.amount, currency, vendor: this.bills.find((x) => x.id === allocations[0]!.billId)!.vendor, billPaymentId: payment.id, billId: allocations[0]!.billId });
    }
    // MUT-1448: the posted expenses that still need their receipt (one ask across every cheque's payment).
    return json({ ...made[0]!, payments: made, receiptAsk: { expenseIds: made.flatMap((p) => p.allocations.map((a) => a.postedExpenseId)) } }, 201);
  }

  /** D9, cumulative: round½↑(vat × paidAfter / gross) − vatPostedBefore; the settling part takes the rest. */
  private vatShare(bill: StubBill, partMinor: number): string | null {
    if (!bill.vat) return null;
    const gross = minorOf(bill.amount, bill.currency);
    const vat = minorOf(bill.vat.vat, bill.currency);
    const before = bill.paidMinor ?? 0;
    const after = before + partMinor;
    const postedBefore = Math.round((vat * before) / gross);
    const share = after >= gross ? vat - postedBefore : Math.round((vat * after) / gross) - postedBefore;
    return decimalOf(share, bill.currency);
  }

  private payables() {
    const open = this.bills.map((b) => this.view(b)).filter((b) => b.status === 'OPEN');
    const currencies = [...new Set(open.map((b) => b.currency))].sort();
    return {
      asOf: this.host.today,
      currencies: currencies.map((currency) => {
        const rows = open.filter((b) => b.currency === currency);
        const bucket = (lo: number, hi: number) => decimalOf(rows.filter((b) => b.daysOverdue >= lo && b.daysOverdue <= hi && (lo > 0 || !b.overdue)).reduce((s, b) => s + minorOf(b.outstanding, currency), 0), currency);
        const sum = (list: typeof rows) => decimalOf(list.reduce((s, b) => s + minorOf(b.outstanding, currency), 0), currency);
        return {
          currency,
          outstanding: sum(rows),
          overdue: sum(rows.filter((b) => b.overdue)),
          openBills: rows.length,
          overdueBills: rows.filter((b) => b.overdue).length,
          aging: { notDue: sum(rows.filter((b) => !b.overdue)), days1To30: bucket(1, 30), days31To60: bucket(31, 60), days60Plus: bucket(61, Number.MAX_SAFE_INTEGER) },
        };
      }),
    };
  }
}
