/**
 * MUT-1415 (MUT-1443, MUT-1478, MUT-1623's routes): cheques in the in-memory portal API, answering the way the server does:
 * `GET /v1/cheques` (by due date, toClear, same-cheque lookup), `POST /v1/cheques/read` (each call answers the next
 * seeded reading), `POST /v1/cheques/{id}/{action}` (deposit, clear, bounce, undo-bounce, return, undo-return, If-Match on
 * the version) and `POST /v1/cheque-bundles`. A cheque saved with an income (`cheque` on POST /v1/income) joins the
 * list. Money is decimal strings; nothing is computed beyond the sums a list needs.
 */

type Json = Record<string, unknown>;
type Answer = { status: number; contentType?: string; body: string };

export type StubChequeState = 'IN_HAND' | 'DEPOSITED' | 'CLEARED' | 'BOUNCED' | 'ISSUED' | 'RETURNED';

export interface StubCheque {
  id: string;
  direction: 'RECEIVED' | 'ISSUED';
  paymentId: string | null;
  number: string;
  bankCode: string;
  bankName?: string | null;
  branch: string;
  account: string;
  amount: string;
  currency: string;
  maturityOn: string;
  drawerName: string | null;
  state: StubChequeState;
  version: number;
  clientName: string | null;
  /** MUT-1424: a cheque paid with names the bill payment or the expense it paid, and who it is made out to. */
  billPaymentId?: string | null;
  billId?: string | null;
  expenseId?: string | null;
  payeeName?: string | null;
  /** MUT-1827: the photo kept with it (an attachment of the profile), shown as a thumbnail on its payment's row. */
  imageFileId?: string | null;
  /** The state a bounce or return came from, for the same-day undo. */
  previous?: StubChequeState;
}

/** What a cheque photo reads as (the fields of `ChequeReadResponse`). */
export interface StubChequeRead {
  fields: { number: string | null; bankCode: string | null; branch: string | null; account: string | null; amount: string | null; currency: string | null; date: string | null; payeeName: string | null; drawerName: string | null };
  confidence: Record<string, number>;
  direction?: 'RECEIVED' | 'ISSUED' | 'UNSORTED';
  /** MUT-1827: the server's flag; absent, no printed line read (as the server decides). */
  notCheque?: boolean;
  match?: { customerId: string | null; receivableId: string | null };
  /** MUT-1647: the AI fallback was not asked because the payer's reads ran out. */
  aiSkipped?: 'limit' | null;
}

/** A cheque that arrived by email and waits To confirm (MUT-1483). */
export interface StubIntake {
  id: string;
  classifiedAs: 'CHEQUE_RECEIVED' | 'UNSORTED';
  fields: StubChequeRead['fields'];
  confidence: Record<string, number>;
  customerId: string | null;
  receivedOn: string;
  version?: number;
  /** MUT-1825: the emailed picture (an attachment the portal asks a link for). */
  imageFileId?: string;
}

export interface ChequesSeed {
  rows?: StubCheque[];
  /** Emailed cheques waiting To confirm. */
  intakes?: StubIntake[];
  /** Answered in order, one per photo; the last one repeats. */
  reads?: StubChequeRead[];
}

export interface ChequesHost {
  today: string;
  /** Adds a POSTED CHEQUE payment of the client to Received and returns its id. */
  addPayment: (p: { customerId: string | null; amount: string; currency: string; receivedOn: string }) => string;
  clientName: (customerId: string | null) => string | null;
  /** MUT-1424: a returned cheque reverses its bill payment (the bill owes it again), restores it on Undo, or makes its expense a bill due today. */
  reverseBillPayment?: (billPaymentId: string) => void;
  restoreBillPayment?: (billPaymentId: string) => void;
  makeBillOfExpense?: (expenseId: string) => void;
}

function json(body: unknown, status = 200): Answer {
  return { status, contentType: 'application/json', body: JSON.stringify(body) };
}
const notFound = () => json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
const invalidOwner = () => json({ error: { code: 'VALIDATION_FAILED', message: 'owner', details: { reason: 'CHEQUE_OWNER_REQUIRED' } } }, 422);
const conflict = (reason: string) => json({ error: { code: 'CONFLICT', message: reason, details: { reason } } }, 409);

const NEXT: Record<string, Partial<Record<string, { from: StubChequeState[]; to: StubChequeState | 'previous' }>>> = {
  RECEIVED: { deposit: { from: ['IN_HAND'], to: 'DEPOSITED' }, 'undo-deposit': { from: ['DEPOSITED'], to: 'IN_HAND' }, 'undo-clear': { from: ['CLEARED'], to: 'previous' }, clear: { from: ['IN_HAND', 'DEPOSITED'], to: 'CLEARED' }, bounce: { from: ['IN_HAND', 'DEPOSITED'], to: 'BOUNCED' }, 'undo-bounce': { from: ['BOUNCED'], to: 'previous' } },
  ISSUED: { 'undo-clear': { from: ['CLEARED'], to: 'previous' }, clear: { from: ['ISSUED'], to: 'CLEARED' }, return: { from: ['ISSUED'], to: 'RETURNED' }, 'undo-return': { from: ['RETURNED'], to: 'previous' } },
};

export class ChequesStub {
  readonly rows: StubCheque[];
  private readonly reads: StubChequeRead[];
  readonly intakes: StubIntake[];
  private readCount = 0;
  /** The photos the reader kept (MUT-1827): their attachments answer a download, so a payment row can show the thumbnail. */
  private readonly images = new Set<string>();
  private serial = 0;

  constructor(seed: ChequesSeed, private readonly host: ChequesHost) {
    this.rows = [...(seed.rows ?? [])];
    this.reads = seed.reads ?? [];
    this.intakes = [...(seed.intakes ?? [])];
  }

  private id(): string {
    return `ccc00000-0000-4000-8000-${String(++this.serial).padStart(12, '0')}`;
  }

  /** A cheque saved with an income or a settle. */
  record(cheque: Json, payment: { id: string; amount: string; currency: string; customerId: string | null }): void {
    this.rows.push(this.row(cheque, payment.amount, payment.currency, payment.id, this.host.clientName(payment.customerId)));
  }

  /** MUT-1424: a cheque the business pays with, saved with a bill payment (`cheques[]`) or an expense (`cheque`). */
  recordIssued(cheque: Json, paid: { amount: string; currency: string; vendor: string | null; billPaymentId?: string; billId?: string; expenseId?: string }): void {
    this.rows.push({ ...this.row(cheque, paid.amount, paid.currency, null, paid.vendor), direction: 'ISSUED', state: 'ISSUED', drawerName: null, payeeName: (cheque.payeeName as string | undefined) ?? paid.vendor, billPaymentId: paid.billPaymentId ?? null, billId: paid.billId ?? null, expenseId: paid.expenseId ?? null });
  }

  hasImage(id: string): boolean {
    return this.images.has(id);
  }

  /** MUT-1827: the cheque of a direct expense, as the expense carries it (null while it has none). */
  chequeOfExpense(expenseId: string): unknown {
    const row = this.rows.find((r) => r.expenseId === expenseId);
    return row ? this.view(row) : null;
  }

  /** The cheque of a bill payment, as the bill payments list carries it. */
  chequeOfBillPayment(billPaymentId: string): unknown {
    const row = this.rows.find((r) => r.billPaymentId === billPaymentId);
    return row ? this.view(row) : null;
  }

  private row(c: Json, amount: string, currency: string, paymentId: string | null, clientName: string | null): StubCheque {
    return {
      id: this.id(),
      direction: 'RECEIVED',
      paymentId,
      number: String(c.number),
      bankCode: String(c.bankCode),
      bankName: (c.bankName as string | undefined) ?? null,
      branch: String(c.branch),
      account: String(c.account),
      amount,
      currency,
      maturityOn: String(c.maturityOn),
      drawerName: (c.drawerName as string | null | undefined) ?? null,
      imageFileId: (c.imageFileId as string | null | undefined) ?? null,
      state: 'IN_HAND',
      version: 1,
      clientName,
    };
  }

  private view(r: StubCheque) {
    return {
      id: r.id,
      direction: r.direction,
      paymentId: r.paymentId,
      billPaymentId: r.billPaymentId ?? null,
      expenseId: r.expenseId ?? null,
      number: r.number,
      bankCode: r.bankCode,
      bankName: r.bankName ?? null,
      branch: r.branch,
      account: r.account,
      amount: r.amount,
      currency: r.currency,
      maturityOn: r.maturityOn,
      postDated: r.maturityOn > this.host.today,
      drawerName: r.drawerName,
      payeeName: r.payeeName ?? null,
      state: r.state,
      stateOn: this.host.today,
      toClear: r.direction === 'RECEIVED' ? r.state === 'IN_HAND' || r.state === 'DEPOSITED' : r.state === 'ISSUED',
      bundleId: null,
      imageFileId: r.imageFileId ?? null,
      readId: null,
      version: r.version,
      createdAt: `${this.host.today}T10:00:00.000Z`,
    };
  }

  private listRow(r: StubCheque) {
    return { ...this.view(r), counterparty: r.clientName ? { kind: r.direction === 'RECEIVED' ? 'CUSTOMER' : 'VENDOR', id: null, name: r.clientName } : null, opens: r.paymentId ? { kind: 'PAYMENT', id: r.paymentId } : r.billId ? { kind: 'BILL', id: r.billId } : r.expenseId ? { kind: 'EXPENSE', id: r.expenseId } : null };
  }

  answer(method: string, path: string, query: URLSearchParams, body: Json | null, ifMatch: string | undefined): Answer | undefined {
    const seg = path.split('/').filter(Boolean); // v1, cheques, id?, action?
    if (seg[1] === 'cheque-bundles' && method === 'POST') return this.bundle(body ?? {});
    if (seg[1] !== 'cheques') return undefined;
    if (seg[2] === 'read' && method === 'POST') return this.readOne();
    if (seg[2] === 'return-reasons' && method === 'GET') {
      const item = (code: string, en: string, common: boolean) => ({ code, labels: { ar: en, en, he: en }, common, hidden: false });
      return json({ source: 'Bank of Israel, appendix 305 section A', versionDate: '2024-01-01', items: [item('2', 'Insufficient funds', true), item('3', 'Account closed', true), item('6', 'Payment stopped', true), item('12', 'Signature differs', false)] });
    }
    if (seg[2] === 'to-confirm') return this.toConfirm(method, seg[3], seg[4], body, ifMatch);
    if (method === 'GET' && !seg[2]) {
      const direction = query.get('direction');
      const same = query.get('number') ? { bankCode: query.get('bankCode'), branch: query.get('branch'), number: query.get('number') } : null;
      const rows = this.rows
        .filter((r) => (!direction || r.direction === direction) && (query.get('toClear') !== 'true' || this.view(r).toClear) && (!same || (r.bankCode === same.bankCode && r.branch === same.branch && r.number === same.number)))
        .sort((a, b) => (a.maturityOn === b.maturityOn ? (a.id < b.id ? -1 : 1) : a.maturityOn < b.maturityOn ? -1 : 1));
      return json({ items: rows.map((r) => this.listRow(r)), nextCursor: null });
    }
    if (method === 'POST' && !seg[2]) return this.attach(body ?? {});
    if (method === 'POST' && seg[2] && seg[3]) return this.change(seg[2], seg[3], ifMatch);
    return notFound();
  }

  /** MUT-1483: the list, Confirm (records the payment and its cheque, edits over the read) and Dismiss. */
  private toConfirm(method: string, id: string | undefined, action: string | undefined, body: Json | null, ifMatch: string | undefined): Answer {
    if (method === 'GET' && !id) {
      return json({
        items: this.intakes.map((i) => ({
          id: i.id, classifiedAs: i.classifiedAs, source: 'email', fields: i.fields, confidence: i.confidence, directionConfidence: 0.05, paymentAccountId: null,
          match: { customerId: i.customerId, receivableId: null }, imageFileId: i.imageFileId ?? this.id(), readId: this.id(), receivedOn: i.receivedOn, version: i.version ?? 1, createdAt: `${i.receivedOn}T08:00:00.000Z`,
        })),
      });
    }
    const at = this.intakes.findIndex((i) => i.id === id);
    if (method !== 'POST' || !id || at < 0) return notFound();
    const intake = this.intakes[at]!;
    if (ifMatch !== String(intake.version ?? 1)) return conflict('VERSION_MISMATCH');
    this.intakes.splice(at, 1);
    if (action === 'dismiss') return json({ id, classifiedAs: intake.classifiedAs, status: 'DISMISSED', paymentId: null, cheque: null });
    const b = body ?? {};
    if (b.direction === 'ISSUED') return json({ id, classifiedAs: 'CHEQUE_ISSUED', status: 'PENDING', paymentId: null, cheque: null });
    const customerId = (b.customerId as string | undefined) ?? intake.customerId;
    const paymentId = this.host.addPayment({ customerId, amount: String(b.amount ?? intake.fields.amount), currency: String(b.currency ?? intake.fields.currency ?? 'ILS'), receivedOn: String(b.receivedOn ?? this.host.today) });
    const row = this.row({ number: b.number ?? intake.fields.number, bankCode: b.bankCode ?? intake.fields.bankCode, branch: b.branch ?? intake.fields.branch, account: b.account ?? intake.fields.account, maturityOn: b.maturityOn ?? intake.fields.date, drawerName: b.drawerName ?? intake.fields.drawerName }, String(b.amount ?? intake.fields.amount), String(b.currency ?? intake.fields.currency ?? 'ILS'), paymentId, this.host.clientName(customerId));
    this.rows.push(row);
    return json({ id, classifiedAs: intake.classifiedAs, status: 'CONFIRMED', paymentId, cheque: this.view(row) });
  }

  private readOne(): Answer {
    const read = this.reads[Math.min(this.readCount, this.reads.length - 1)];
    this.readCount += 1;
    if (!read) return json({ error: { code: 'VALIDATION_FAILED', message: 'unreadable', details: { reason: 'CHEQUE_UNREADABLE' } } }, 422);
    const imageFileId = this.id();
    this.images.add(imageFileId);
    return json({
      readId: this.id(),
      imageFileId,
      fields: read.fields,
      confidence: read.confidence,
      aiRead: false,
      notCheque: read.notCheque ?? !(read.fields.number || read.fields.bankCode || read.fields.branch || read.fields.account),
      direction: read.direction ?? 'RECEIVED',
      directionConfidence: 0.05,
      paymentAccountId: null,
      match: read.match ?? { customerId: null, receivableId: null },
      aiSkipped: read.aiSkipped ?? null,
    });
  }

  /** MUT-1623 G6: cheque details on a CHEQUE bill payment saved without them. */
  private attach(body: Json): Answer {
    const billPaymentId = body.billPaymentId as string | undefined;
    const expenseId = body.expenseId as string | undefined;
    if (!billPaymentId && !expenseId) return invalidOwner();
    if (this.rows.some((r) => (billPaymentId && r.billPaymentId === billPaymentId) || (expenseId && r.expenseId === expenseId))) return conflict('CHEQUE_EXISTS');
    const row: StubCheque = { ...this.row(body, '0.00', 'ILS', null, null), direction: 'ISSUED', state: 'ISSUED', billPaymentId: billPaymentId ?? null, expenseId: expenseId ?? null, payeeName: (body.payeeName as string | undefined) ?? null, drawerName: null };
    this.rows.push(row);
    return json(this.view(row), 201);
  }

  private change(id: string, action: string, ifMatch: string | undefined): Answer {
    const row = this.rows.find((r) => r.id === id);
    if (!row) return notFound();
    if (ifMatch !== String(row.version)) return conflict('VERSION_MISMATCH');
    const rule = NEXT[row.direction]?.[action];
    if (!rule || !rule.from.includes(row.state)) return conflict('CHEQUE_STATE');
    const before = row.state;
    row.state = rule.to === 'previous' ? (row.previous ?? (row.direction === 'RECEIVED' ? 'DEPOSITED' : 'ISSUED')) : rule.to;
    if (action === 'bounce' || action === 'return' || action === 'clear') row.previous = before;
    row.version += 1;
    if (row.direction === 'ISSUED' && action === 'return') {
      if (row.billPaymentId) this.host.reverseBillPayment?.(row.billPaymentId);
      else if (row.expenseId) this.host.makeBillOfExpense?.(row.expenseId);
    }
    if (row.direction === 'ISSUED' && action === 'undo-return' && row.billPaymentId) this.host.restoreBillPayment?.(row.billPaymentId);
    return json({ cheque: this.view(row), paymentStatus: row.state === 'BOUNCED' || row.state === 'RETURNED' ? 'REVERSED' : 'POSTED', reopenedReceivableIds: [], owedId: action === 'bounce' ? this.id() : null, billId: row.billId ?? null });
  }

  private bundle(body: Json): Answer {
    const customerId = (body.customerId as string | undefined) ?? null;
    const currency = String(body.currency);
    const receivedOn = String(body.receivedOn ?? this.host.today);
    const cheques = (body.cheques as Json[]) ?? [];
    const bundleId = this.id();
    const made = cheques.map((c) => {
      const paymentId = this.host.addPayment({ customerId, amount: String(c.amount), currency, receivedOn });
      const row = this.row(c, String(c.amount), currency, paymentId, this.host.clientName(customerId));
      this.rows.push(row);
      return row;
    });
    return json({ bundleId, payments: made.map((r) => ({ id: r.paymentId })), cheques: made.map((r) => this.view(r)) }, 201);
  }
}
